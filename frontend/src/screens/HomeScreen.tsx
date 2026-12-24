import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  Radio,
  Search,
  X,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import {
  AssignmentQuestionsOverlay,
  type SelectedAssignmentTarget,
} from '../components/AssignmentQuestionsOverlay';
import {
  CodePlaygroundOverlay,
  type CodingPlaygroundTarget,
} from '../components/CodePlaygroundOverlay';
import { QuizOverlay, type SelectedQuizTarget } from '../components/QuizOverlay';
import { ErrorBanner } from '../components/ErrorBanner';
import { LectureVideoSection } from '../components/LectureVideoSection';
import { formatDisplayError, isUnauthorizedError } from '../services/errors';
import {
  downloadLectureAsset,
  fetchAllLectures,
  fetchAssessments,
  fetchAssignments,
  fetchBatchPerformance,
  fetchContests,
  fetchLectureSlots,
  fetchSheetTimetable,
  openExternalUrl,
  openLectureWindow,
  openLiveLectureWindow,
  openPlaygroundPopup,
  resolveAssignmentQuestionPlayground,
  revealFileInFinder,
  type AssessmentItem,
  type AssignmentItem,
  type BatchPerformanceMetrics,
  type ContestItem,
  type LectureAsset,
  type LectureItem,
  type LectureSlotItem,
  type SheetTimetablePayload,
  type SheetTimetableSlot,
} from '../services/bridge';
import { detectSemester, type DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';

type HomeView = 'overview' | 'lectures' | 'assignments' | 'contests' | 'quizzes';
type AssignmentFilter = 'all' | 'pending' | 'submitted';
type AttemptFilter = 'all' | 'attempted' | 'missed';

interface HomeScreenProps {
  session: AuthSession;
  activeBatch: DegreeBatch | null;
  batchError: string | null;
  onRetryBatches: () => void;
  onSessionExpired: () => void;
}

interface ArcGaugeProps {
  percent: number;
  compact?: boolean;
  loading?: boolean;
  gradientId: string;
}

function toTimestampMs(value?: string | number | null): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') {
    return value > 1e12 ? value : value * 1000;
  }
  if (/^\d+$/.test(value)) {
    const num = Number(value);
    return num > 1e12 ? num : num * 1000;
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function formatShortDate(value?: string | number | null): string {
  const ms = toTimestampMs(value);
  if (ms === null) return '—';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTime(value?: string | number | null): string | null {
  const ms = toTimestampMs(value);
  if (ms === null) return null;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  const datePart = date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timePart = date
    .toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
    .toUpperCase();
  return `${datePart} ${timePart}`;
}

function getQuestionDifficulty(difficultyType?: number | null): {
  label: string;
  tone: 'easy' | 'medium' | 'hard';
} | null {
  switch (difficultyType) {
    case 1:
    case 2:
      return { label: 'easy', tone: 'easy' };
    case 3:
      return { label: 'medium', tone: 'medium' };
    case 4:
    case 5:
      return { label: 'hard', tone: 'hard' };
    default:
      return null;
  }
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
            <stop offset="0%" stopColor="var(--home-rail-start)" />
            <stop offset="62%" stopColor="var(--home-rail-mid)" />
            <stop offset="100%" stopColor="var(--home-rail-end)" />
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

type TimetableSource = 'newton' | 'sheets';

const DAY_LABELS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
const DAY_FULL_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

function detectCampus(batchTitle: string): string | null {
  const lower = batchTitle.toLowerCase();
  if (lower.includes('svyasa') || lower.includes('s-vyasa') || lower.includes('vyasa')) {
    return 's-vyasa';
  }
  if (lower.includes('adypu') || lower.includes('pune')) {
    return 'adypu';
  }
  if (lower.includes('smru') || lower.includes('st. mary') || lower.includes('st mary')) {
    return 'smru';
  }
  if (lower.includes('rishihood') || lower.includes('sonipat') || /\bru\b/.test(lower)) {
    return 'rishihood';
  }
  return null;
}

function getMondayOfWeek(baseDate: Date, weekOffset: number): Date {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  const day = d.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMon + weekOffset * 7);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getSheetBatchKey(campus: string, sem: string): string {
  return `tohu_sheet_batch_${campus}_${sem}`;
}

function readSheetBatch(campus: string, sem: string): string | null {
  try {
    return localStorage.getItem(getSheetBatchKey(campus, sem));
  } catch {
    return null;
  }
}

function saveSheetBatch(campus: string, sem: string, batch: string): void {
  try {
    localStorage.setItem(getSheetBatchKey(campus, sem), batch);
  } catch {}
}

function isSheetSlotVisible(slot: SheetTimetableSlot, selectedBatch: string | null): boolean {
  if (slot.isClass === false) return false;
  if (!slot.batches || slot.batches.length === 0) return true;
  if (slot.batches.some((b) => b.trim().toUpperCase() === 'ALL')) return true;
  if (!selectedBatch) return false;
  const target = selectedBatch.trim().toUpperCase();
  return slot.batches.some((b) => b.trim().toUpperCase() === target);
}

export function HomeScreen({
  session,
  activeBatch,
  batchError,
  onRetryBatches,
  onSessionExpired,
}: HomeScreenProps) {
  const [view, setView] = useState<HomeView>('overview');

  const [metrics, setMetrics] = useState<BatchPerformanceMetrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [perfError, setPerfError] = useState<string | null>(null);
  const [perfRetryKey, setPerfRetryKey] = useState(0);

  const [lectures, setLectures] = useState<LectureItem[] | null>(null);
  const [assignments, setAssignments] = useState<AssignmentItem[] | null>(null);
  const [assessments, setAssessments] = useState<AssessmentItem[] | null>(null);
  const [contests, setContests] = useState<ContestItem[] | null>(null);

  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailRetryKey, setDetailRetryKey] = useState(0);

  const [lectureSubjectFilter, setLectureSubjectFilter] = useState<string>('ALL');
  const [selectedLecture, setSelectedLecture] = useState<LectureItem | null>(null);
  const [downloadingAssets, setDownloadingAssets] = useState<Record<string, boolean>>({});
  const [downloadedAssets, setDownloadedAssets] = useState<Record<string, string>>({});
  const [assetError, setAssetError] = useState<string | null>(null);
  const [failedAsset, setFailedAsset] = useState<LectureAsset | null>(null);
  const [assignmentFilter, setAssignmentFilter] = useState<AssignmentFilter>('all');
  const [selectedAssignment, setSelectedAssignment] =
    useState<SelectedAssignmentTarget | null>(null);
  const [selectedQuiz, setSelectedQuiz] = useState<SelectedQuizTarget | null>(null);
  const [openingQuestionKey, setOpeningQuestionKey] = useState<string | null>(null);
  const [activeCodingTarget, setActiveCodingTarget] = useState<{
    assignmentHash: string;
    questionHash: string;
    target: CodingPlaygroundTarget;
  } | null>(null);
  const codingDirtyRef = useRef(false);
  const [playgroundError, setPlaygroundError] = useState<string | null>(null);
  const [failedPlayground, setFailedPlayground] = useState<{
    courseHash: string;
    assignmentHash: string;
    questionHash: string;
    title: string;
    assignmentTitle?: string;
    courseName?: string;
  } | null>(null);

  const openAssignmentQuestion = useCallback(
    async (params: {
      courseHash: string;
      assignmentHash: string;
      questionHash: string;
      title: string;
      assignmentTitle?: string;
      courseName?: string;
    }) => {
      const qKey = `${params.assignmentHash}:${params.questionHash}`;
      setPlaygroundError(null);
      setFailedPlayground(null);
      setOpeningQuestionKey(qKey);
      try {
        const resolved = await resolveAssignmentQuestionPlayground(
          session.access_token,
          params.courseHash,
          params.assignmentHash,
          params.questionHash
        );
        if (resolved.question_type === 3 && resolved.playground_type === 'code') {
          codingDirtyRef.current = false;
          setActiveCodingTarget({
            assignmentHash: params.assignmentHash,
            questionHash: params.questionHash,
            target: {
              playgroundHash: resolved.playground_hash,
              fallbackUrl: resolved.url,
              title: params.title,
              assignmentTitle: params.assignmentTitle,
              courseName: params.courseName,
            },
          });
        } else {
          await openPlaygroundPopup(
            resolved.playground_hash,
            resolved.url,
            params.title
          );
        }
      } catch (err) {
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setPlaygroundError(formatDisplayError(err));
        setFailedPlayground(params);
      } finally {
        setOpeningQuestionKey((curr) => (curr === qKey ? null : curr));
      }
    },
    [session.access_token, onSessionExpired]
  );

  const handleCloseCodingOverlay = useCallback(() => {
    setActiveCodingTarget(null);
    if (codingDirtyRef.current) {
      codingDirtyRef.current = false;
      setDetailRetryKey((k) => k + 1);
      setPerfRetryKey((k) => k + 1);
    }
  }, []);

  const handleCodingSubmissionUpdate = useCallback(
    (passedAll: boolean) => {
      codingDirtyRef.current = true;
      const active = activeCodingTarget;
      if (passedAll && active) {
        setAssignments((prev) =>
          prev
            ? prev.map((a) =>
                a.hash === active.assignmentHash
                  ? {
                      ...a,
                      assignment_questions: a.assignment_questions.map((q) =>
                        q.hash === active.questionHash
                          ? { ...q, attempt_status: 3 }
                          : q
                      ),
                    }
                  : a
              )
            : prev
        );
      }
    },
    [activeCodingTarget]
  );
  const [contestFilter, setContestFilter] = useState<AttemptFilter>('all');
  const [quizFilter, setQuizFilter] = useState<AttemptFilter>('all');
  const [assignmentSearch, setAssignmentSearch] = useState('');
  const [quizSearch, setQuizSearch] = useState('');

  const [timetableSource, setTimetableSource] = useState<TimetableSource>('newton');
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(() => {
    const today = new Date().getDay();
    return today === 0 ? 0 : Math.min(5, today - 1);
  });

  const [lectureSlots, setLectureSlots] = useState<LectureSlotItem[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [slotsRetryKey, setSlotsRetryKey] = useState(0);
  const [nowTs, setNowTs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowTs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const [sheetPayload, setSheetPayload] = useState<SheetTimetablePayload | null>(null);
  const [sheetFetched, setSheetFetched] = useState(false);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [selectedSheetBatch, setSelectedSheetBatch] = useState<string | null>(null);
  const [pickingSheetBatch, setPickingSheetBatch] = useState(false);

  const campusId = useMemo(
    () => (activeBatch ? detectCampus(activeBatch.fullLabel || activeBatch.label) : null),
    [activeBatch]
  );
  const semesterNum = useMemo(
    () => (activeBatch ? detectSemester(activeBatch.label || activeBatch.fullLabel) : '1'),
    [activeBatch]
  );

  const weekDays = useMemo(() => {
    const monday = getMondayOfWeek(new Date(), weekOffset);
    return Array.from({ length: 6 }, (_, i) => {
      const date = new Date(monday);
      date.setDate(monday.getDate() + i);
      return date;
    });
  }, [weekOffset]);

  useEffect(() => {
    setSheetPayload(null);
    setSheetFetched(false);
    setSheetError(null);
    setPickingSheetBatch(false);
    if (campusId) {
      setSelectedSheetBatch(readSheetBatch(campusId, semesterNum));
    } else {
      setSelectedSheetBatch(null);
    }
  }, [activeBatch, campusId, semesterNum]);

  useEffect(() => {
    if (!activeBatch || activeBatch.subjects.length === 0) {
      setLectureSlots([]);
      return;
    }

    const startMs = weekDays[0].getTime();
    const endDate = new Date(weekDays[5]);
    endDate.setHours(23, 59, 59, 999);
    const endMs = endDate.getTime();
    const courseHashes = activeBatch.subjects.map((s) => s.hash);

    let cancelled = false;
    setSlotsLoading(true);
    setSlotsError(null);

    fetchLectureSlots(session.access_token, activeBatch.hash, courseHashes, startMs, endMs)
      .then((data) => {
        if (!cancelled) setLectureSlots(data);
      })
      .catch((err) => {
        if (cancelled) return;
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setSlotsError(formatDisplayError(err));
      })
      .finally(() => {
        if (!cancelled) setSlotsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session.access_token, activeBatch, weekDays, slotsRetryKey, onSessionExpired]);

  useEffect(() => {
    if (timetableSource !== 'sheets' || sheetFetched) return;

    if (!campusId) {
      setSheetPayload(null);
      setSheetFetched(true);
      return;
    }

    let cancelled = false;
    setSheetLoading(true);
    setSheetError(null);

    fetchSheetTimetable(campusId, semesterNum)
      .then((payload) => {
        if (cancelled) return;
        setSheetPayload(payload);
        setSheetFetched(true);
        if (payload && payload.availableBatches.length > 0) {
          const saved = readSheetBatch(campusId, semesterNum);
          if (saved && payload.availableBatches.includes(saved)) {
            setSelectedSheetBatch(saved);
            setPickingSheetBatch(false);
          } else {
            setSelectedSheetBatch(null);
            setPickingSheetBatch(true);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSheetError(formatDisplayError(err));
          setSheetFetched(true);
        }
      })
      .finally(() => {
        if (!cancelled) setSheetLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [timetableSource, sheetFetched, campusId, semesterNum]);

  const newtonDaySlots = useMemo(() => {
    const target = weekDays[selectedDayIdx];
    if (!target) return [];
    const y = target.getFullYear();
    const m = target.getMonth();
    const d = target.getDate();
    return lectureSlots.filter((slot) => {
      const dt = new Date(slot.start_timestamp);
      return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d;
    });
  }, [lectureSlots, weekDays, selectedDayIdx]);

  const sheetDaySlots = useMemo(() => {
    if (!sheetPayload) return [];
    const targetDayName = DAY_FULL_NAMES[selectedDayIdx].toLowerCase();
    const targetDayNum = selectedDayIdx + 1;
    return sheetPayload.schedule
      .filter((slot) => {
        const dayMatches =
          slot.day.trim().toLowerCase() === targetDayName ||
          slot.dayOfWeek === targetDayNum;
        return dayMatches && isSheetSlotVisible(slot, selectedSheetBatch);
      })
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [sheetPayload, selectedDayIdx, selectedSheetBatch]);

  function handleTtCardPointerMove(e: React.MouseEvent<HTMLElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    e.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--spot-opacity', '1');
  }

  function handleTtCardPointerLeave(e: React.MouseEvent<HTMLElement>) {
    e.currentTarget.style.setProperty('--spot-opacity', '0');
  }

  function handleTtCtaPointerMove(e: React.MouseEvent<HTMLButtonElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    e.currentTarget.style.setProperty('--bx', `${x.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--by', `${y.toFixed(1)}%`);
  }

  function handleJumpToToday() {
    const today = new Date().getDay();
    setWeekOffset(0);
    setSelectedDayIdx(today === 0 ? 0 : Math.min(5, today - 1));
  }

  const selectedDateHeading = useMemo(() => {
    const target = weekDays[selectedDayIdx];
    if (!target) return '';
    const weekday = target.toLocaleDateString('en-IN', { weekday: 'long' });
    const rest = target.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    return `${weekday} — ${rest}`;
  }, [weekDays, selectedDayIdx]);

  useEffect(() => {
    setLectures(null);
    setAssignments(null);
    setAssessments(null);
    setContests(null);
    setLectureSubjectFilter('ALL');
    setSelectedLecture(null);
    setSelectedAssignment(null);
    setSelectedQuiz(null);
    setOpeningQuestionKey(null);
    setPlaygroundError(null);
    setFailedPlayground(null);
    setDownloadedAssets({});
    setAssetError(null);
    setFailedAsset(null);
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
        if (cancelled) return;
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setPerfError(formatDisplayError(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session.access_token, activeBatch, perfRetryKey, onSessionExpired]);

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
          if (cancelled) return;
          if (isUnauthorizedError(err)) {
            onSessionExpired();
            return;
          }
          setDetailError(formatDisplayError(err));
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
          if (cancelled) return;
          if (isUnauthorizedError(err)) {
            onSessionExpired();
            return;
          }
          setDetailError(formatDisplayError(err));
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
          if (cancelled) return;
          if (isUnauthorizedError(err)) {
            onSessionExpired();
            return;
          }
          setDetailError(formatDisplayError(err));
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
          if (cancelled) return;
          if (isUnauthorizedError(err)) {
            onSessionExpired();
            return;
          }
          setDetailError(formatDisplayError(err));
        })
        .finally(() => {
          if (!cancelled) setDetailLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [
    view,
    activeBatch,
    session.access_token,
    lectures,
    assignments,
    assessments,
    contests,
    detailRetryKey,
    onSessionExpired,
  ]);

  const handleAssetAction = async (asset: LectureAsset) => {
    const url = getAssetUrl(asset);
    if (!url) return;

    setAssetError(null);
    setFailedAsset(null);
    const isUpload = Boolean(asset.user_upload?.url);

    if (!isUpload) {
      try {
        await openExternalUrl(url);
      } catch (err) {
        setAssetError(formatDisplayError(err));
        setFailedAsset(asset);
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
          setAssetError(formatDisplayError(err));
          setFailedAsset(asset);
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
      setAssetError(formatDisplayError(err));
      setFailedAsset(asset);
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
    const rows = assignments
      .map((a) => {
        const questions = a.assignment_questions ?? [];
        const solvedCount = questions.filter((q) => q.attempt_status === 3).length;
        const totalCount = questions.length;
        const completed = totalCount > 0 && solvedCount === totalCount;
        const published = a.start_timestamp ?? null;
        const deadline = a.end_timestamp ?? questions[0]?.deadline ?? null;
        const publishedMs = toTimestampMs(published) ?? toTimestampMs(deadline) ?? 0;

        return {
          hash: a.hash,
          courseHash: a.course.hash,
          title: a.title,
          subject: a.course.short_display_name || a.course.title,
          published,
          publishedMs,
          deadline,
          completed,
          solvedCount,
          totalCount,
          questions,
        };
      })
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        if (b.publishedMs !== a.publishedMs) return b.publishedMs - a.publishedMs;
        return a.title.localeCompare(b.title);
      });

    if (assignmentFilter === 'pending') {
      const pending = rows.filter((r) => !r.completed);
      const q = assignmentSearch.trim().toLowerCase();
      if (!q) return pending;
      return pending.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.subject.toLowerCase().includes(q) ||
          r.questions.some((item) => item.question_title.toLowerCase().includes(q))
      );
    }
    if (assignmentFilter === 'submitted') {
      const submitted = rows.filter((r) => r.completed);
      const q = assignmentSearch.trim().toLowerCase();
      if (!q) return submitted;
      return submitted.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.subject.toLowerCase().includes(q) ||
          r.questions.some((item) => item.question_title.toLowerCase().includes(q))
      );
    }
    const q = assignmentSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.subject.toLowerCase().includes(q) ||
        r.questions.some((item) => item.question_title.toLowerCase().includes(q))
    );
  }, [assignments, assignmentFilter, assignmentSearch]);

  const filteredQuizzes = useMemo(() => {
    if (!assessments) return [];
    const base =
      quizFilter === 'attempted'
        ? assessments.filter((q) => Boolean(q.course_user_assessment_mapping?.completed))
        : quizFilter === 'missed'
          ? assessments.filter((q) => !q.course_user_assessment_mapping?.completed)
          : assessments;
    const query = quizSearch.trim().toLowerCase();
    if (!query) return base;
    return base.filter((q) => {
      const courseName = (q.course.short_display_name || q.course.title || '').toLowerCase();
      return q.title.toLowerCase().includes(query) || courseName.includes(query);
    });
  }, [assessments, quizFilter, quizSearch]);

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
                <ErrorBanner
                  message={batchError || perfError!}
                  retrying={loading}
                  onRetry={() => {
                    if (batchError) onRetryBatches();
                    if (perfError) setPerfRetryKey((k) => k + 1);
                  }}
                />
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

              <section className="home-timetable" aria-label="Timetable">
                <div className="tt-header">
                  <div className="tt-heading-group">
                    <span className="tt-kicker">TIMETABLE</span>
                    <h2 className="tt-title">{selectedDateHeading}</h2>
                  </div>

                  <div className="tt-controls">
                    {timetableSource === 'newton' && weekOffset !== 0 && (
                      <button
                        type="button"
                        className="tt-chip-btn pressable"
                        onClick={handleJumpToToday}
                      >
                        Today
                      </button>
                    )}

                    {timetableSource === 'sheets' &&
                      sheetPayload &&
                      sheetPayload.availableBatches.length > 0 &&
                      selectedSheetBatch && (
                        <button
                          type="button"
                          className={`tt-chip-btn pressable${pickingSheetBatch ? ' is-active' : ''}`}
                          onClick={() => setPickingSheetBatch((prev) => !prev)}
                        >
                          {selectedSheetBatch}
                        </button>
                      )}

                    <div className="tt-source-toggle" role="tablist" aria-label="Timetable source">
                      {(
                        [
                          { id: 'newton', label: 'Newton Portal' },
                          { id: 'sheets', label: 'Google Sheet' },
                        ] as const
                      ).map((option) => {
                        const isActive = timetableSource === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            className={`tt-source-btn${isActive ? ' is-active' : ''}`}
                            onClick={() => setTimetableSource(option.id)}
                          >
                            {isActive && (
                              <motion.span
                                layoutId="tt-source-pill"
                                className="tt-source-indicator"
                                transition={TACTILE_SPRING}
                              />
                            )}
                            <span className="tt-source-label">{option.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="tt-day-strip">
                  {timetableSource === 'newton' && (
                    <button
                      type="button"
                      className="tt-nav-arrow pressable"
                      aria-label="Previous week"
                      onClick={() => setWeekOffset((w) => w - 1)}
                    >
                      <ChevronLeft size={15} />
                    </button>
                  )}

                  <div className="tt-days">
                    {weekDays.map((date, idx) => {
                      const isSelected = idx === selectedDayIdx;
                      const isToday = date.toDateString() === new Date().toDateString();
                      return (
                        <button
                          key={DAY_LABELS[idx]}
                          type="button"
                          aria-pressed={isSelected}
                          className={`tt-day-btn pressable${isSelected ? ' is-active' : ''}${isToday ? ' is-today' : ''}`}
                          onClick={() => setSelectedDayIdx(idx)}
                        >
                          {isSelected && (
                            <motion.span
                              layoutId="tt-day-pill"
                              className="tt-day-indicator"
                              transition={TACTILE_SPRING}
                            />
                          )}
                          <span className="tt-day-inner">
                            <span className="tt-day-name">{DAY_LABELS[idx]}</span>
                            {timetableSource === 'newton' && (
                              <span className="tt-day-num">{date.getDate()}</span>
                            )}
                            {isToday && <span className="tt-today-dot" aria-hidden="true" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {timetableSource === 'newton' && (
                    <button
                      type="button"
                      className="tt-nav-arrow pressable"
                      aria-label="Next week"
                      onClick={() => setWeekOffset((w) => w + 1)}
                    >
                      <ChevronRight size={15} />
                    </button>
                  )}
                </div>

                <AnimatePresence mode="wait" initial={false}>
                  {timetableSource === 'newton' ? (
                    <motion.div
                      key={`newton-${weekOffset}-${selectedDayIdx}`}
                      className="tt-list"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={TACTILE_SPRING}
                    >
                      {slotsError && (
                        <ErrorBanner
                          message={slotsError}
                          retrying={slotsLoading}
                          onRetry={() => setSlotsRetryKey((k) => k + 1)}
                        />
                      )}
                      {slotsLoading && lectureSlots.length === 0 ? (
                        <div className="tt-empty">Loading schedule...</div>
                      ) : newtonDaySlots.length === 0 ? (
                        <div className="tt-empty">No classes scheduled for this day.</div>
                      ) : (
                        newtonDaySlots.map((slot) => {
                          const now = nowTs;
                          const isLive =
                            now >= slot.start_timestamp && now <= slot.end_timestamp;
                          const isUpcoming = now < slot.start_timestamp;
                          const statusLabel = isLive
                            ? 'Live'
                            : isUpcoming
                              ? 'Upcoming'
                              : 'Done';
                          const hasMeta =
                            Boolean(slot.room) || slot.additional_courses.length > 0;
                          const canJoinNow =
                            Boolean(slot.lecture_hash) &&
                            (isLive || slot.can_join_lecture);
                          const showJoinBtn = isUpcoming || isLive || canJoinNow;
                          const hasAction = showJoinBtn || Boolean(slot.lecture_hash);

                          return (
                            <article
                              key={slot.hash}
                              className={`tt-card tt-newton-card${isLive ? ' is-live' : ''}${!isLive && !isUpcoming ? ' is-done' : ''}`}
                              onMouseMove={handleTtCardPointerMove}
                              onMouseLeave={handleTtCardPointerLeave}
                            >
                              <div className="tt-newton-inner">
                                <div className="tt-newton-top">
                                  <div className="tt-newton-info">
                                    <div className="tt-newton-meta-row">
                                      <h3 className="tt-newton-title">
                                        {slot.course_name}
                                      </h3>
                                      <span
                                        className={`tt-newton-status${isLive ? ' is-live' : isUpcoming ? ' is-upcoming' : ''}`}
                                      >
                                        <span
                                          className="tt-newton-status-dot"
                                          aria-hidden="true"
                                        />
                                        <span>{statusLabel}</span>
                                      </span>
                                    </div>

                                    {slot.lecture_title && (
                                      <p className="tt-newton-topic">
                                        {slot.lecture_title}
                                      </p>
                                    )}
                                  </div>

                                  <span
                                    className={`tt-newton-time-pill${isLive ? ' is-live' : isUpcoming ? ' is-upcoming' : ''}`}
                                  >
                                    <Clock size={12} aria-hidden="true" />
                                    <span>
                                      {formatClock(slot.start_timestamp)} –{' '}
                                      {formatClock(slot.end_timestamp)}
                                    </span>
                                  </span>
                                </div>

                                {(hasMeta || hasAction) && (
                                  <>
                                    <div className="tt-newton-divider" />
                                    <div className="tt-newton-bottom">
                                      <div className="tt-newton-location-group">
                                        {slot.room && (
                                          <span className="tt-newton-room-pill">
                                            <MapPin size={12} aria-hidden="true" />
                                            <span>{slot.room}</span>
                                          </span>
                                        )}
                                        {slot.additional_courses.map((extra) => (
                                          <span
                                            key={extra}
                                            className="tt-newton-course-tag"
                                          >
                                            {extra}
                                          </span>
                                        ))}
                                      </div>

                                      {hasAction && (
                                        <div className="tt-card-actions">
                                          {showJoinBtn ? (
                                            <button
                                              type="button"
                                              className={`tt-join-btn${canJoinNow ? ' pressable' : ''}`}
                                              disabled={!canJoinNow}
                                              title={
                                                canJoinNow
                                                  ? undefined
                                                  : 'Available once this class starts'
                                              }
                                              onMouseMove={
                                                canJoinNow
                                                  ? handleTtCtaPointerMove
                                                  : undefined
                                              }
                                              onClick={() => {
                                                if (!canJoinNow || !slot.lecture_hash) {
                                                  return;
                                                }
                                                openLiveLectureWindow(
                                                  slot.lecture_hash,
                                                  slot.course_name
                                                ).catch(() => {});
                                              }}
                                            >
                                              <span className="tt-join-inner">
                                                <Radio size={13} />
                                                <span>
                                                  {canJoinNow ? 'Join Live' : 'Join Class'}
                                                </span>
                                              </span>
                                            </button>
                                          ) : (
                                            <button
                                              type="button"
                                              className="tt-open-btn pressable"
                                              onClick={() =>
                                                openLectureWindow(
                                                  slot.course_hash,
                                                  slot.lecture_hash!,
                                                  slot.lecture_title ||
                                                    slot.course_name
                                                ).catch(() => {})
                                              }
                                            >
                                              <ExternalLink size={12} />
                                              <span>Open</span>
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  </>
                                )}
                              </div>
                            </article>
                          );
                        })
                      )}
                    </motion.div>
                  ) : (
                    <motion.div
                      key={`sheets-${selectedDayIdx}-${selectedSheetBatch ?? 'none'}-${pickingSheetBatch ? 'pick' : 'view'}`}
                      className="tt-list"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={TACTILE_SPRING}
                    >
                      {sheetError && (
                        <ErrorBanner
                          message={sheetError}
                          retrying={sheetLoading}
                          onRetry={() => {
                            setSheetError(null);
                            setSheetFetched(false);
                          }}
                        />
                      )}
                      {sheetLoading ? (
                        <div className="tt-empty">Loading Google Sheet timetable...</div>
                      ) : !sheetPayload ? (
                        <div className="tt-empty">Coming soon to your campus.</div>
                      ) : pickingSheetBatch ||
                        (sheetPayload.availableBatches.length > 0 && !selectedSheetBatch) ? (
                        <div
                          className="tt-batch-prompt"
                          onMouseMove={handleTtCardPointerMove}
                          onMouseLeave={handleTtCardPointerLeave}
                        >
                          <div className="tt-batch-prompt-head">
                            {selectedSheetBatch && (
                              <button
                                type="button"
                                className="tt-batch-back-btn pressable"
                                onClick={() => setPickingSheetBatch(false)}
                              >
                                <ArrowLeft size={12} />
                                <span>Back to timetable</span>
                              </button>
                            )}
                            <span className="tt-kicker">SECTION</span>
                            <h3 className="tt-batch-prompt-title">Choose your batch</h3>
                            <p className="tt-batch-prompt-sub">
                              Filter the campus sheet to show only your classes.
                            </p>
                          </div>
                          <div className="tt-batch-grid">
                            {sheetPayload.availableBatches.map((batchName) => {
                              const isSelected = batchName === selectedSheetBatch;
                              return (
                                <button
                                  key={batchName}
                                  type="button"
                                  aria-pressed={isSelected}
                                  className={`tt-batch-option pressable${isSelected ? ' is-active' : ''}`}
                                  onClick={() => {
                                    if (campusId) {
                                      saveSheetBatch(campusId, semesterNum, batchName);
                                    }
                                    setSelectedSheetBatch(batchName);
                                    setPickingSheetBatch(false);
                                  }}
                                >
                                  {batchName}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : sheetDaySlots.length === 0 ? (
                        <div className="tt-empty">No classes scheduled for this day.</div>
                      ) : (
                        sheetDaySlots.map((slot) => {
                          const hasMeta =
                            Boolean(slot.room) || slot.batches.length > 0;
                          return (
                            <article
                              key={slot.id}
                              className="tt-card"
                              onMouseMove={handleTtCardPointerMove}
                              onMouseLeave={handleTtCardPointerLeave}
                            >
                              <div className="tt-card-layout">
                                <div className="tt-time-rail">
                                  <span className="tt-time-start">{slot.startTime}</span>
                                  <span className="tt-time-end">{slot.endTime}</span>
                                </div>

                                <div className="tt-card-body">
                                  <div className="tt-card-head">
                                    <span className="tt-card-subject">{slot.subject}</span>
                                  </div>

                                  {hasMeta && (
                                    <div className="tt-card-meta">
                                      {slot.room && (
                                        <span className="tt-meta-pill">
                                          <MapPin size={11} />
                                          <span>{slot.room}</span>
                                        </span>
                                      )}
                                      {slot.batches.map((b) => (
                                        <span key={b} className="tt-meta-tag">
                                          {b}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </article>
                          );
                        })
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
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

              {detailError && (
                <ErrorBanner
                  message={detailError}
                  retrying={detailLoading}
                  onRetry={() => setDetailRetryKey((k) => k + 1)}
                />
              )}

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
                        <div className="lecture-inspector-top-left">
                          <button
                            type="button"
                            className="inspector-back-btn pressable"
                            onClick={() => setSelectedLecture(null)}
                          >
                            <ArrowLeft size={12} />
                            <span>Back</span>
                          </button>
                          <span className="home-card-tag">
                            {selectedLecture.course.short_display_name || selectedLecture.course.title}
                          </span>
                        </div>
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

                      <LectureVideoSection
                        lecture={selectedLecture}
                        accessToken={session.access_token}
                        hasRecording={hasVideoRecording(selectedLecture)}
                        onSessionExpired={onSessionExpired}
                      />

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
                              <ErrorBanner
                                message={assetError}
                                onRetry={
                                  failedAsset
                                    ? () => handleAssetAction(failedAsset)
                                    : undefined
                                }
                              />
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
                    Click an assignment name for full details, or any question to open its playground.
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
                <div className="detail-toolbar-right">
                  <div className="detail-search-wrap">
                    <Search size={13} className="detail-search-icon" aria-hidden="true" />
                    <input
                      type="search"
                      className="detail-search-input"
                      value={assignmentSearch}
                      placeholder="Search assignments or questions…"
                      aria-label="Search assignments"
                      onChange={(e) => setAssignmentSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape' && assignmentSearch) {
                          e.stopPropagation();
                          setAssignmentSearch('');
                        }
                      }}
                    />
                    {assignmentSearch && (
                      <button
                        type="button"
                        className="detail-search-clear"
                        aria-label="Clear assignment search"
                        onClick={() => setAssignmentSearch('')}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                  <span className="detail-count">{filteredAssignments.length} assignments</span>
                </div>
              </div>

              {detailError && (
                <ErrorBanner
                  message={detailError}
                  retrying={detailLoading}
                  onRetry={() => setDetailRetryKey((k) => k + 1)}
                />
              )}

              {playgroundError && (
                <ErrorBanner
                  message={playgroundError}
                  retrying={Boolean(openingQuestionKey)}
                  onRetry={
                    failedPlayground
                      ? () => openAssignmentQuestion(failedPlayground)
                      : undefined
                  }
                />
              )}

              <div className="assign-groups">
                {detailLoading && !assignments ? (
                  <div className="detail-table">
                    <div className="detail-empty">Loading assignments...</div>
                  </div>
                ) : filteredAssignments.length === 0 ? (
                  <div className="detail-table">
                    <div className="detail-empty">
                      {assignmentSearch.trim()
                        ? `No assignments match "${assignmentSearch.trim()}".`
                        : 'No assignments found.'}
                    </div>
                  </div>
                ) : (
                  filteredAssignments.map((row) => {
                    const releaseLabel =
                      row.published !== null ? formatShortDate(row.published) : null;
                    const deadlineLabel = formatDateTime(row.deadline);

                    return (
                      <section key={row.hash} className="assign-group">
                        <button
                          type="button"
                          className="assign-group-head"
                          onClick={() =>
                            setSelectedAssignment({
                              courseHash: row.courseHash,
                              assignmentHash: row.hash,
                              title: row.title,
                              courseName: row.subject,
                              backLabel: 'Back to Assignments',
                            })
                          }
                        >
                          <div className="assign-group-copy">
                            <span className="assign-group-subject">{row.subject}</span>
                            <span className="assign-group-title">
                              <span>{row.title}</span>
                              <ChevronRight size={14} className="assign-group-chevron" />
                            </span>
                            {(releaseLabel || deadlineLabel) && (
                              <span className="assign-group-dates">
                                {releaseLabel && <span>Release - {releaseLabel}</span>}
                                {releaseLabel && deadlineLabel && (
                                  <span className="assign-date-dot" aria-hidden="true">
                                    •
                                  </span>
                                )}
                                {deadlineLabel && <span>Deadline - {deadlineLabel}</span>}
                              </span>
                            )}
                          </div>

                          <div className="assign-group-meta">
                            {row.totalCount > 0 && (
                              <span className="assign-group-progress">
                                {row.solvedCount} / {row.totalCount}
                              </span>
                            )}
                            <span
                              className={`detail-status${row.completed ? ' is-good' : ' is-pending'}`}
                            >
                              {row.completed ? 'COMPLETED' : 'PENDING'}
                            </span>
                          </div>
                        </button>

                        {row.questions.length > 0 && (
                          <ul className="assign-q-list" aria-label={`Questions in ${row.title}`}>
                            {row.questions.map((q) => {
                              const isSolved = q.attempt_status === 3;
                              const diff = getQuestionDifficulty(q.difficulty_type);
                              const qKey = `${row.hash}:${q.hash}`;
                              const isOpening = openingQuestionKey === qKey;

                              return (
                                <li key={q.hash} className="assign-q-row">
                                  <button
                                    type="button"
                                    className="assign-q-btn"
                                    disabled={isOpening}
                                    onClick={() =>
                                      openAssignmentQuestion({
                                        courseHash: row.courseHash,
                                        assignmentHash: row.hash,
                                        questionHash: q.hash,
                                        title: q.question_title,
                                        assignmentTitle: row.title,
                                        courseName: row.subject,
                                      })
                                    }
                                  >
                                    <span
                                      className={`assign-q-status${isSolved ? ' is-solved' : ''}`}
                                      aria-label={isSolved ? 'Solved' : 'Pending'}
                                    >
                                      {isOpening ? (
                                        <Loader2 size={12} className="spin" aria-hidden="true" />
                                      ) : isSolved ? (
                                        <Check size={10} strokeWidth={3} />
                                      ) : (
                                        <span className="assign-q-dash" aria-hidden="true" />
                                      )}
                                    </span>
                                    <span className="assign-q-title">{q.question_title}</span>
                                    <span className="assign-q-trailing">
                                      {diff && (
                                        <span className={`assign-q-diff is-${diff.tone}`}>
                                          {diff.label}
                                        </span>
                                      )}
                                      <ChevronRight
                                        size={13}
                                        className="assign-q-open-icon"
                                        aria-hidden="true"
                                      />
                                    </span>
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </section>
                    );
                  })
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

              {detailError && (
                <ErrorBanner
                  message={detailError}
                  retrying={detailLoading}
                  onRetry={() => setDetailRetryKey((k) => k + 1)}
                />
              )}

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
                          setSelectedQuiz({
                            courseHash: c.course_hash,
                            assessmentHash: c.hash,
                            title: c.title,
                            courseName: c.course_name,
                            backLabel: 'Back to Contests',
                          });
                        } else {
                          setSelectedAssignment({
                            courseHash: c.course_hash,
                            assignmentHash: c.hash,
                            title: c.title,
                            courseName: c.course_name,
                            backLabel: 'Back to Contests',
                          });
                        }
                      }}
                    >
                      <div className="detail-cell-main">
                        <span className="detail-row-title">
                          {c.title}
                          <ChevronRight size={13} className="detail-inline-icon" />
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
                <div className="detail-toolbar-right">
                  <div className="detail-search-wrap">
                    <Search size={13} className="detail-search-icon" aria-hidden="true" />
                    <input
                      type="search"
                      className="detail-search-input"
                      value={quizSearch}
                      placeholder="Search quizzes…"
                      aria-label="Search quizzes"
                      onChange={(e) => setQuizSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape' && quizSearch) {
                          e.stopPropagation();
                          setQuizSearch('');
                        }
                      }}
                    />
                    {quizSearch && (
                      <button
                        type="button"
                        className="detail-search-clear"
                        aria-label="Clear quiz search"
                        onClick={() => setQuizSearch('')}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                  <span className="detail-count">{filteredQuizzes.length} quizzes</span>
                </div>
              </div>

              {detailError && (
                <ErrorBanner
                  message={detailError}
                  retrying={detailLoading}
                  onRetry={() => setDetailRetryKey((k) => k + 1)}
                />
              )}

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
                  <div className="detail-empty">
                    {quizSearch.trim()
                      ? `No quizzes match "${quizSearch.trim()}".`
                      : 'No quizzes found.'}
                  </div>
                ) : (
                  filteredQuizzes.map((q) => {
                    const mapping = q.course_user_assessment_mapping;
                    const attempted = Boolean(mapping?.completed);
                    return (
                      <button
                        key={q.hash}
                        type="button"
                        className="detail-table-row detail-row-btn detail-cols-assignments"
                        onClick={() =>
                          setSelectedQuiz({
                            courseHash: q.course.hash,
                            assessmentHash: q.hash,
                            title: q.title,
                            courseName: q.course.short_display_name || q.course.title,
                            backLabel: 'Back to Quizzes',
                          })
                        }
                      >
                        <div className="detail-cell-main">
                          <span className="detail-row-title">
                            {q.title}
                            <ChevronRight size={13} className="detail-inline-icon" />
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

      {typeof document !== 'undefined' &&
        createPortal(
          <>
            <AnimatePresence>
              {selectedAssignment && (
                <AssignmentQuestionsOverlay
                  session={session}
                  target={selectedAssignment}
                  onClose={() => setSelectedAssignment(null)}
                  onSessionExpired={onSessionExpired}
                />
              )}
            </AnimatePresence>

            <AnimatePresence>
              {activeCodingTarget && (
                <CodePlaygroundOverlay
                  key={activeCodingTarget.target.playgroundHash}
                  session={session}
                  target={activeCodingTarget.target}
                  onClose={handleCloseCodingOverlay}
                  onSessionExpired={onSessionExpired}
                  onSubmissionUpdate={handleCodingSubmissionUpdate}
                />
              )}
            </AnimatePresence>

            <AnimatePresence>
              {selectedQuiz && (
                <QuizOverlay
                  session={session}
                  target={selectedQuiz}
                  onClose={() => setSelectedQuiz(null)}
                  onSubmitted={(result) => {
                    setAssessments((prev) =>
                      prev
                        ? prev.map((item) =>
                            item.hash === result.hash
                              ? {
                                  ...item,
                                  course_user_assessment_mapping: {
                                    ...item.course_user_assessment_mapping,
                                    completed: true,
                                    total_question_count:
                                      item.course_user_assessment_mapping?.total_question_count ??
                                      result.total_questions,
                                  },
                                }
                              : item
                          )
                        : prev
                    );
                    setContests((prev) =>
                      prev
                        ? prev.map((item) =>
                            item.kind === 'quiz' && item.hash === result.hash
                              ? { ...item, attempted: true }
                              : item
                          )
                        : prev
                    );
                  }}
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
