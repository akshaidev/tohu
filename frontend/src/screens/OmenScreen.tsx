import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Minus, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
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

interface SimDelta {
  attend: number;
  skip: number;
}

function handleGlassPointerMove(e: React.MouseEvent<HTMLElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 100;
  const y = ((e.clientY - rect.top) / rect.height) * 100;
  e.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--spot-opacity', '1');
}

function handleGlassPointerLeave(e: React.MouseEvent<HTMLElement>) {
  e.currentTarget.style.setProperty('--spot-opacity', '0');
}

export function OmenScreen({ session, activeBatch }: OmenScreenProps) {
  const [threshold, setThreshold] = useState<Threshold>(readAttendanceThreshold);
  const [statsMap, setStatsMap] = useState<Map<string, SubjectAttendanceStat>>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [simMap, setSimMap] = useState<Record<string, SimDelta>>({});

  const combinations = useMemo(
    () => (activeBatch ? readCombinations(activeBatch.hash) : []),
    [activeBatch]
  );

  const displaySubjects = useMemo(
    () => buildDisplaySubjects(activeBatch?.subjects ?? [], combinations),
    [activeBatch, combinations]
  );

  useEffect(() => {
    setExpandedId(null);
    setSimMap({});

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

  function adjustSim(id: string, field: 'attend' | 'skip', delta: number) {
    setSimMap((prev) => {
      const current = prev[id] ?? { attend: 0, skip: 0 };
      const nextVal = Math.max(0, Math.min(99, current[field] + delta));
      const updated = { ...current, [field]: nextVal };
      if (updated.attend === 0 && updated.skip === 0) {
        const clone = { ...prev };
        delete clone[id];
        return clone;
      }
      return { ...prev, [id]: updated };
    });
  }

  function resetSim(id: string) {
    setSimMap((prev) => {
      if (!prev[id]) return prev;
      const clone = { ...prev };
      delete clone[id];
      return clone;
    });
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

        const sim = simMap[item.id] ?? { attend: 0, skip: 0 };
        const hasSim = sim.attend > 0 || sim.skip > 0;
        const baseMetrics = computeMetrics(attended, held, threshold);
        const projected = hasSim
          ? computeMetrics(attended + sim.attend, held + sim.attend + sim.skip, threshold)
          : baseMetrics;

        return {
          item,
          attended,
          held,
          foundAny,
          sim,
          hasSim,
          metrics: baseMetrics,
          projected,
        };
      })
      .filter((r) => statsMap.size === 0 || r.foundAny);
  }, [displaySubjects, statsMap, threshold, simMap]);

  const overall = useMemo(
    () =>
      computeOverall(
        rows.map((r) => ({ attended: r.attended, held: r.held })),
        threshold
      ),
    [rows, threshold]
  );

  const overallIsShort = (overall.need ?? 0) > 0;
  const overallPctClamped =
    overall.pct !== null ? Math.max(0, Math.min(100, overall.pct)) : 0;

  return (
    <main className="home-shell omen-shell">
      <div className="home-container omen-container">
        <motion.div
          className="omen-stack"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={FLUID_SPRING}
        >
          <header className="omen-header">
            <div className="omen-heading-copy">
              <span className="omen-kicker">OMEN</span>
              <h1 className="omen-title">Attendance Ledger</h1>
              <p className="omen-subtitle">
                Standing and recovery buffer against a {threshold}% cutoff.
              </p>
            </div>

            <div className="omen-controls">
              <div
                className="omen-threshold-toggle"
                role="tablist"
                aria-label="Attendance threshold"
              >
                {([75, 65] as const).map((value) => {
                  const isActive = threshold === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`omen-threshold-btn pressable${isActive ? ' is-active' : ''}`}
                      onClick={() => handleThresholdChange(value)}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="omen-threshold-pill"
                          className="omen-threshold-indicator"
                          transition={TACTILE_SPRING}
                        />
                      )}
                      <span className="omen-threshold-label">
                        {value === 75 ? '75% Standard' : '65% Medical'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                className="omen-refresh-btn pressable"
                aria-label="Refresh attendance"
                title="Refresh attendance"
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

          <section
            className="omen-glass-card omen-summary"
            aria-label="Overall attendance standing"
            onMouseMove={handleGlassPointerMove}
            onMouseLeave={handleGlassPointerLeave}
          >
            <div className="omen-summary-main">
              <div className="omen-summary-left">
                <span className="omen-micro-label">OVERALL</span>
                <div className="omen-summary-value-row">
                  <span className="omen-summary-pct">
                    {loading && statsMap.size === 0 ? '—' : overall.pctDisplay}
                  </span>
                  <span className="omen-summary-record">
                    {loading && statsMap.size === 0
                      ? 'Loading…'
                      : `${overall.record} attended`}
                  </span>
                </div>
              </div>

              <div className="omen-summary-right">
                {overall.totalHeld === 0 ? (
                  <span className="omen-summary-delta is-neutral">—</span>
                ) : overallIsShort ? (
                  <div className="omen-summary-delta is-need">
                    <span className="omen-delta-num">{overall.needDisplay}</span>
                    <span className="omen-delta-label">Required</span>
                  </div>
                ) : (
                  <div className="omen-summary-delta is-merit">
                    <span className="omen-delta-num">{overall.skipDisplay}</span>
                    <span className="omen-delta-label">Merit buffer</span>
                  </div>
                )}
              </div>
            </div>

            <div className="omen-meter" aria-hidden="true">
              <div className="omen-meter-track">
                <motion.div
                  className={`omen-meter-fill${overall.totalHeld > 0 && overallIsShort ? ' is-need' : ''}`}
                  initial={false}
                  animate={{ width: `${overallPctClamped}%` }}
                  transition={FLUID_SPRING}
                />
                <motion.span
                  className="omen-meter-cutoff"
                  initial={false}
                  animate={{ left: `${threshold}%` }}
                  transition={TACTILE_SPRING}
                />
              </div>
              <div className="omen-meter-caption">
                <span>0%</span>
                <motion.span
                  className="omen-meter-cutoff-label"
                  initial={false}
                  animate={{ left: `${threshold}%` }}
                  transition={TACTILE_SPRING}
                >
                  {threshold}% cutoff
                </motion.span>
                <span>100%</span>
              </div>
            </div>
          </section>

          <section
            className="omen-glass-card omen-ledger"
            aria-label="Subject attendance ledger"
            onMouseMove={handleGlassPointerMove}
            onMouseLeave={handleGlassPointerLeave}
          >
            <div className="omen-table-head omen-cols">
              <span>SUBJECT</span>
              <span>RECORD</span>
              <span>ATTENDANCE</span>
              <span className="omen-right-head">STANDING</span>
            </div>

            {loading && statsMap.size === 0 ? (
              <div className="omen-empty">Calculating subject standings…</div>
            ) : rows.length === 0 ? (
              <div className="omen-empty">No subjects available for this semester.</div>
            ) : (
              <div className="omen-rows">
                {rows.map(({ item, sim, hasSim, metrics, projected }) => {
                  const isExpanded = expandedId === item.id;
                  const activeMetrics = hasSim ? projected : metrics;
                  const isShort = (activeMetrics.need ?? 0) > 0;
                  const isEmpty = activeMetrics.pct === null;
                  const pctClamped =
                    activeMetrics.pct !== null
                      ? Math.max(0, Math.min(100, activeMetrics.pct))
                      : 0;

                  return (
                    <div
                      key={item.id}
                      className={`omen-row-group${isExpanded ? ' is-expanded' : ''}`}
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        className="omen-row-btn omen-cols"
                        onClick={() =>
                          setExpandedId((curr) => (curr === item.id ? null : item.id))
                        }
                      >
                        <div className="omen-subject-cell">
                          <span className="omen-subject-title">
                            {item.isCombined && (
                              <span className="omen-combined-dot" aria-hidden="true" />
                            )}
                            <span className="omen-subject-name-text">{item.name}</span>
                            {hasSim && <span className="omen-sim-tag">Simulated</span>}
                          </span>
                          {item.isCombined && (
                            <span className="omen-subject-sub">{item.fullName}</span>
                          )}
                          {!isEmpty && (
                            <div className="omen-row-bar" aria-hidden="true">
                              <motion.div
                                className={`omen-row-bar-fill${isShort ? ' is-need' : ''}`}
                                initial={false}
                                animate={{ width: `${pctClamped}%` }}
                                transition={FLUID_SPRING}
                              />
                              <span
                                className="omen-row-bar-cutoff"
                                style={{ left: `${threshold}%` }}
                              />
                            </div>
                          )}
                        </div>

                        <span className="omen-record">{activeMetrics.record}</span>

                        <span
                          className={`omen-pct${isEmpty ? '' : isShort ? ' is-need' : ' is-merit'}`}
                        >
                          {activeMetrics.pctDisplay}
                        </span>

                        <div className="omen-status-cell">
                          {isEmpty ? (
                            <span className="omen-badge is-neutral">—</span>
                          ) : isShort ? (
                            <span className="omen-badge is-need">
                              Required · {activeMetrics.needDisplay}
                            </span>
                          ) : (
                            <span className="omen-badge is-merit">
                              Merit · {activeMetrics.skipDisplay}
                            </span>
                          )}
                          <ChevronDown
                            size={14}
                            className={`omen-chevron${isExpanded ? ' is-open' : ''}`}
                            aria-hidden="true"
                          />
                        </div>
                      </button>

                      <AnimatePresence initial={false}>
                        {isExpanded && (
                          <motion.div
                            key="sim-panel"
                            className="omen-sim-collapse"
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={TACTILE_SPRING}
                          >
                            <div className="omen-sim-panel">
                              <div className="omen-sim-copy">
                                <span className="omen-micro-label">WHAT-IF</span>
                                <span className="omen-sim-hint">
                                  {hasSim
                                    ? `From ${metrics.record} (${metrics.pctDisplay}) → ${projected.record} (${projected.pctDisplay})`
                                    : 'Preview upcoming classes without changing your records.'}
                                </span>
                              </div>

                              <div className="omen-sim-controls">
                                <div className="omen-stepper">
                                  <span className="omen-stepper-label">Attend</span>
                                  <div className="omen-stepper-group">
                                    <button
                                      type="button"
                                      className="omen-step-btn pressable"
                                      aria-label={`Decrease attended classes for ${item.name}`}
                                      disabled={sim.attend === 0}
                                      onClick={() => adjustSim(item.id, 'attend', -1)}
                                    >
                                      <Minus size={12} />
                                    </button>
                                    <span className="omen-step-val">+{sim.attend}</span>
                                    <button
                                      type="button"
                                      className="omen-step-btn pressable"
                                      aria-label={`Increase attended classes for ${item.name}`}
                                      onClick={() => adjustSim(item.id, 'attend', 1)}
                                    >
                                      <Plus size={12} />
                                    </button>
                                  </div>
                                </div>

                                <div className="omen-stepper">
                                  <span className="omen-stepper-label">Skip</span>
                                  <div className="omen-stepper-group">
                                    <button
                                      type="button"
                                      className="omen-step-btn pressable"
                                      aria-label={`Decrease skipped classes for ${item.name}`}
                                      disabled={sim.skip === 0}
                                      onClick={() => adjustSim(item.id, 'skip', -1)}
                                    >
                                      <Minus size={12} />
                                    </button>
                                    <span className="omen-step-val">+{sim.skip}</span>
                                    <button
                                      type="button"
                                      className="omen-step-btn pressable"
                                      aria-label={`Increase skipped classes for ${item.name}`}
                                      onClick={() => adjustSim(item.id, 'skip', 1)}
                                    >
                                      <Plus size={12} />
                                    </button>
                                  </div>
                                </div>

                                {hasSim && (
                                  <button
                                    type="button"
                                    className="omen-reset-btn pressable"
                                    aria-label={`Reset simulation for ${item.name}`}
                                    title="Reset"
                                    onClick={() => resetSim(item.id)}
                                  >
                                    <RotateCcw size={13} />
                                  </button>
                                )}
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </motion.div>
      </div>
    </main>
  );
}
