import { useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Calendar as CalendarIcon,
  ChevronDown,
  History,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { HistoryScreen } from './HistoryScreen';
import { PredictScreen } from './PredictScreen';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import { ErrorBanner } from '../components/ErrorBanner';
import { formatDisplayError, isUnauthorizedError } from '../services/errors';
import {
  computeMetrics,
  computeOverall,
  readAttendanceThreshold,
  saveAttendanceThreshold,
  type SubjectMetrics,
  type Threshold,
} from '../services/attendanceMath';
import { fetchSubjectStats, type SubjectAttendanceStat } from '../services/bridge';
import { buildDisplaySubjects, readCombinations } from '../services/combinations';
import type { DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';

interface OmenScreenProps {
  session: AuthSession;
  activeBatch: DegreeBatch | null;
  onSessionExpired: () => void;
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

interface OmenOdometerProps {
  pct: number | null;
  threshold: Threshold;
  isShort: boolean;
  label: string;
}

function OmenOdometer({ pct, threshold, isShort, label }: OmenOdometerProps) {
  const uid = useId().replace(/:/g, '');
  const meritGradId = `omen-odo-merit-${uid}`;
  const needGradId = `omen-odo-need-${uid}`;
  const hasValue = pct !== null;
  const clamped = hasValue ? Math.max(0, Math.min(100, pct)) : 0;

  const vbW = 144;
  const vbH = 84;
  const cx = vbW / 2;
  const cy = 69;
  const radius = 49;
  const strokeWidth = 8.5;
  const arcPath = `M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`;
  const arcLength = Math.PI * radius;
  const dashOffset = arcLength * (1 - clamped / 100);

  const knobAngle = Math.PI * (1 - clamped / 100);
  const knobX = cx + radius * Math.cos(knobAngle);
  const knobY = cy - radius * Math.sin(knobAngle);

  const cutoffAngle = Math.PI * (1 - threshold / 100);
  const cutInner = radius - strokeWidth / 2 - 2.5;
  const cutOuter = radius + strokeWidth / 2 + 2.5;
  const cutX1 = cx + cutInner * Math.cos(cutoffAngle);
  const cutY1 = cy - cutInner * Math.sin(cutoffAngle);
  const cutX2 = cx + cutOuter * Math.cos(cutoffAngle);
  const cutY2 = cy - cutOuter * Math.sin(cutoffAngle);

  const ticks = Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI * (1 - i / 12);
    const isMajor = i % 3 === 0;
    const rInner = radius + 7.5;
    const rOuter = rInner + (isMajor ? 4.5 : 2.5);
    return {
      x1: cx + rInner * Math.cos(a),
      y1: cy - rInner * Math.sin(a),
      x2: cx + rOuter * Math.cos(a),
      y2: cy - rOuter * Math.sin(a),
      isMajor,
    };
  });

  return (
    <div
      className="omen-odo"
      role="img"
      aria-label={hasValue ? `${label}: ${pct.toFixed(1)}%` : `${label}: no lectures`}
    >
      <svg viewBox={`0 0 ${vbW} ${vbH}`} className="omen-odo-svg" aria-hidden="true">
        <defs>
          <linearGradient id={meritGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--om-odo-start)" />
            <stop offset="58%" stopColor="var(--om-odo-mid)" />
            <stop offset="100%" stopColor="var(--om-odo-end)" />
          </linearGradient>
          <linearGradient id={needGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--om-need-start)" />
            <stop offset="100%" stopColor="var(--om-need-end)" />
          </linearGradient>
        </defs>

        {ticks.map((t, idx) => (
          <line
            key={idx}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            strokeWidth={t.isMajor ? 1.25 : 0.85}
            className="omen-odo-tick"
          />
        ))}

        <path
          d={arcPath}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          className="omen-odo-track"
        />

        <motion.path
          d={arcPath}
          fill="none"
          stroke={`url(#${isShort ? needGradId : meritGradId})`}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={arcLength}
          initial={false}
          animate={{
            strokeDashoffset: dashOffset,
            opacity: hasValue && clamped > 0 ? 1 : 0,
          }}
          transition={FLUID_SPRING}
        />

        <motion.line
          initial={false}
          animate={{ x1: cutX1, y1: cutY1, x2: cutX2, y2: cutY2 }}
          transition={TACTILE_SPRING}
          className="omen-odo-cutoff"
        />

        <motion.circle
          r={3.2}
          className={`omen-odo-knob${isShort ? ' is-need' : ''}`}
          initial={false}
          animate={{
            cx: knobX,
            cy: knobY,
            opacity: hasValue && clamped > 0 ? 1 : 0,
            scale: hasValue && clamped > 0 ? 1 : 0.5,
          }}
          transition={FLUID_SPRING}
        />
      </svg>

      <div
        className={`omen-odo-readout${hasValue ? (isShort ? ' is-need' : ' is-merit') : ''}`}
      >
        {hasValue ? (
          <>
            <span className="omen-odo-num">{Math.round(clamped)}</span>
            <span className="omen-odo-unit">%</span>
          </>
        ) : (
          <span className="omen-odo-num">—</span>
        )}
      </div>
    </div>
  );
}

export function OmenScreen({
  session,
  activeBatch,
  onSessionExpired,
}: OmenScreenProps) {
  const [threshold, setThreshold] = useState<Threshold>(readAttendanceThreshold);
  const [statsMap, setStatsMap] = useState<Map<string, SubjectAttendanceStat>>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [simMap, setSimMap] = useState<Record<string, SimDelta>>({});
  const [predictOpen, setPredictOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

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
        if (cancelled) return;
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setError(formatDisplayError(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session.access_token, activeBatch, refreshKey, onSessionExpired]);

  function handleThresholdChange(next: Threshold) {
    setThreshold(next);
    saveAttendanceThreshold(next);
  }

  function setSimValues(id: string, attend: number, skip: number) {
    setSimMap((prev) => {
      const clampedAttend = Math.max(0, Math.min(99, attend));
      const clampedSkip = Math.max(0, Math.min(99, skip));
      if (clampedAttend === 0 && clampedSkip === 0) {
        if (!prev[id]) return prev;
        const clone = { ...prev };
        delete clone[id];
        return clone;
      }
      return { ...prev, [id]: { attend: clampedAttend, skip: clampedSkip } };
    });
  }

  function adjustSim(id: string, field: 'attend' | 'skip', delta: number) {
    const current = simMap[id] ?? { attend: 0, skip: 0 };
    if (field === 'attend') {
      setSimValues(id, current.attend + delta, current.skip);
    } else {
      setSimValues(id, current.attend, current.skip + delta);
    }
  }

  function resetSim(id: string) {
    setSimValues(id, 0, 0);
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
      .filter((r) => statsMap.size === 0 || r.foundAny)
      .sort((a, b) => {
        const tier = (m: SubjectMetrics): number => {
          if (m.pct === null) return 2;
          return (m.need ?? 0) === 0 ? 0 : 1;
        };

        const ta = tier(a.metrics);
        const tb = tier(b.metrics);
        if (ta !== tb) return ta - tb;

        if (ta === 0) {
          const skipDiff = (b.metrics.skip ?? 0) - (a.metrics.skip ?? 0);
          if (skipDiff !== 0) return skipDiff;
          const pctDiff = (b.metrics.pct ?? 0) - (a.metrics.pct ?? 0);
          if (pctDiff !== 0) return pctDiff;
        } else if (ta === 1) {
          const needDiff = (a.metrics.need ?? 0) - (b.metrics.need ?? 0);
          if (needDiff !== 0) return needDiff;
          const pctDiff = (b.metrics.pct ?? 0) - (a.metrics.pct ?? 0);
          if (pctDiff !== 0) return pctDiff;
        }

        return a.item.name.localeCompare(b.item.name);
      });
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
              <div className="omen-controls-stack">
                <div className="omen-action-row">
                  <button
                    type="button"
                    className="omen-predict-btn pressable"
                    disabled={!activeBatch}
                    onClick={() => setPredictOpen(true)}
                  >
                    <CalendarIcon size={14} />
                    <span>Predict</span>
                  </button>
                  <button
                    type="button"
                    className="omen-history-btn pressable"
                    disabled={!activeBatch}
                    onClick={() => setHistoryOpen(true)}
                  >
                    <History size={14} />
                    <span>History</span>
                  </button>
                </div>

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
            <ErrorBanner
              message={error}
              retrying={loading}
              onRetry={() => setRefreshKey((k) => k + 1)}
            />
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
                    <span className="omen-delta-label">Buffer</span>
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
              <span className="omen-center-head">RECORD</span>
              <span className="omen-center-head">ATTENDANCE</span>
              <span className="omen-standing-head">STANDING</span>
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
                  const baseShort = (metrics.need ?? 0) > 0;
                  const pctDelta =
                    hasSim && metrics.pct !== null && projected.pct !== null
                      ? projected.pct - metrics.pct
                      : null;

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
                        </div>

                        <span className="omen-record">{activeMetrics.record}</span>

                        <div className="omen-odo-cell">
                          <OmenOdometer
                            pct={activeMetrics.pct}
                            threshold={threshold}
                            isShort={isShort}
                            label={item.name}
                          />
                        </div>

                        <div className="omen-status-cell">
                          {isEmpty ? (
                            <span className="omen-badge is-neutral">—</span>
                          ) : isShort ? (
                            <span className="omen-badge is-need">
                              Required · {activeMetrics.needDisplay}
                            </span>
                          ) : (
                            <span className="omen-badge is-merit">
                              Buffer · {activeMetrics.skipDisplay}
                            </span>
                          )}
                          <ChevronDown
                            size={15}
                            className={`omen-chevron${isExpanded ? ' is-open' : ''}`}
                            aria-hidden="true"
                          />
                        </div>
                      </button>

                      <AnimatePresence initial={false}>
                        {isExpanded && (() => {
                          const basePctClamped =
                            metrics.pct !== null ? Math.max(0, Math.min(100, metrics.pct)) : 0;
                          const projPctClamped =
                            activeMetrics.pct !== null
                              ? Math.max(0, Math.min(100, activeMetrics.pct))
                              : 0;
                          const crossedUp = hasSim && baseShort && !isShort;
                          const crossedDown = hasSim && !baseShort && isShort;
                          const baseStanding = isEmpty
                            ? '—'
                            : baseShort
                              ? `Required ${metrics.needDisplay}`
                              : `Buffer ${metrics.skipDisplay}`;
                          const projStanding = isEmpty
                            ? '—'
                            : isShort
                              ? `Required ${projected.needDisplay}`
                              : `Buffer ${projected.skipDisplay}`;

                          return (
                            <motion.div
                              key="sim-panel"
                              className="omen-sim-collapse"
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={TACTILE_SPRING}
                            >
                              <div className="omen-sim-panel">
                                <div className="omen-sim-readout">
                                  <div className="omen-sim-head">
                                    <span className="omen-micro-label">WHAT-IF PREDICTION</span>
                                    {crossedUp && (
                                      <span className="omen-sim-cross is-up">
                                        Crosses {threshold}%
                                      </span>
                                    )}
                                    {crossedDown && (
                                      <span className="omen-sim-cross is-down">
                                        Drops below {threshold}%
                                      </span>
                                    )}
                                  </div>

                                  <div className="omen-sim-trajectory">
                                    <span className="omen-sim-from">
                                      <strong>{metrics.pctDisplay}</strong>
                                      <span className="omen-sim-sub">{metrics.record}</span>
                                    </span>
                                    {hasSim && (
                                      <>
                                        <ArrowRight size={13} className="omen-sim-arrow" />
                                        <span
                                          className={`omen-sim-to${isShort ? ' is-need' : ' is-merit'}`}
                                        >
                                          <strong>{projected.pctDisplay}</strong>
                                          <span className="omen-sim-sub">{projected.record}</span>
                                        </span>
                                        {pctDelta !== null && Math.abs(pctDelta) >= 0.05 && (
                                          <span
                                            className={`omen-sim-delta${pctDelta > 0 ? ' is-up' : ' is-down'}`}
                                          >
                                            {pctDelta > 0 ? '+' : ''}
                                            {pctDelta.toFixed(1)}%
                                          </span>
                                        )}
                                      </>
                                    )}
                                  </div>

                                  {!isEmpty && (
                                    <div className="omen-sim-meter" aria-hidden="true">
                                      <div className="omen-sim-track">
                                        <motion.div
                                          className={`omen-sim-fill${isShort ? ' is-need' : ''}`}
                                          initial={false}
                                          animate={{ width: `${projPctClamped}%` }}
                                          transition={FLUID_SPRING}
                                        />
                                        {hasSim && (
                                          <span
                                            className="omen-sim-origin-mark"
                                            style={{ left: `${basePctClamped}%` }}
                                          />
                                        )}
                                        <span
                                          className="omen-sim-cutoff"
                                          style={{ left: `${threshold}%` }}
                                        />
                                      </div>
                                      <div className="omen-sim-standing-line">
                                        {hasSim ? (
                                          <>
                                            <span>{baseStanding}</span>
                                            <ArrowRight size={11} className="omen-sim-arrow" />
                                            <span
                                              className={isShort ? 'is-need' : 'is-merit'}
                                            >
                                              {projStanding}
                                            </span>
                                          </>
                                        ) : (
                                          <span>
                                            Adjust Attend or Skip to preview upcoming classes.
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>

                                <div className="omen-sim-controls-col">
                                  <div className="omen-sim-stepper-list">
                                    <div
                                      className={`omen-stepper${sim.attend > 0 ? ' is-attend-active' : ''}`}
                                    >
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
                                        <span className="omen-step-val">
                                          {sim.attend > 0 ? `+${sim.attend}` : '0'}
                                        </span>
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

                                    <div
                                      className={`omen-stepper${sim.skip > 0 ? ' is-skip-active' : ''}`}
                                    >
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
                                        <span className="omen-step-val">
                                          {sim.skip > 0 ? `+${sim.skip}` : '0'}
                                        </span>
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
                                  </div>

                                  {metrics.pct !== null && (
                                    <div className="omen-sim-presets">
                                      <AnimatePresence initial={false}>
                                        {hasSim && (
                                          <motion.button
                                            key="sim-reset"
                                            type="button"
                                            initial={{ opacity: 0, scale: 0.92 }}
                                            animate={{ opacity: 1, scale: 1 }}
                                            exit={{ opacity: 0, scale: 0.92 }}
                                            transition={TACTILE_SPRING}
                                            className="omen-reset-btn pressable"
                                            aria-label={`Reset simulation for ${item.name}`}
                                            onClick={() => resetSim(item.id)}
                                          >
                                            <RotateCcw size={12} />
                                            <span>Reset</span>
                                          </motion.button>
                                        )}
                                      </AnimatePresence>
                                      {baseShort && (metrics.need ?? 0) > 0 && (
                                        <button
                                          type="button"
                                          className={`omen-preset-btn is-attend pressable${sim.attend === metrics.need && sim.skip === 0 ? ' is-selected' : ''}`}
                                          onClick={() =>
                                            setSimValues(item.id, metrics.need ?? 0, 0)
                                          }
                                        >
                                          Hit {threshold}% (+{metrics.need})
                                        </button>
                                      )}
                                      {!baseShort && (metrics.skip ?? 0) > 0 && (
                                        <button
                                          type="button"
                                          className={`omen-preset-btn is-skip pressable${sim.skip === metrics.skip && sim.attend === 0 ? ' is-selected' : ''}`}
                                          onClick={() =>
                                            setSimValues(item.id, 0, metrics.skip ?? 0)
                                          }
                                        >
                                          Max skip (+{metrics.skip})
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </motion.div>
                          );
                        })()}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </motion.div>
      </div>

      {typeof document !== 'undefined' &&
        createPortal(
          <>
            <AnimatePresence>
              {predictOpen && activeBatch && (
                <PredictScreen
                  activeBatch={activeBatch}
                  threshold={threshold}
                  overall={overall}
                  displaySubjects={displaySubjects}
                  statsMap={statsMap}
                  onClose={() => setPredictOpen(false)}
                />
              )}
            </AnimatePresence>

            <AnimatePresence>
              {historyOpen && activeBatch && (
                <HistoryScreen
                  session={session}
                  activeBatch={activeBatch}
                  displaySubjects={displaySubjects}
                  onClose={() => setHistoryOpen(false)}
                  onSessionExpired={onSessionExpired}
                />
              )}
            </AnimatePresence>
          </>,
          document.body
        )}
    </main>
  );
}
