import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import {
  AssignmentQuestionsOverlay,
  type SelectedAssignmentTarget,
} from '../components/AssignmentQuestionsOverlay';
import { QuizOverlay, type SelectedQuizTarget } from '../components/QuizOverlay';
import { ErrorBanner } from '../components/ErrorBanner';
import { LectureVideoSection } from '../components/LectureVideoSection';
import { formatDisplayError, isUnauthorizedError } from '../services/errors';
import {
  downloadLectureAsset,
  fetchAllLectures,
  fetchAssessments,
  fetchAssignments,
  fetchContests,
  fetchSubjectStats,
  openExternalUrl,
  revealFileInFinder,
  type AssessmentItem,
  type AssignmentItem,
  type ContestItem,
  type LectureAsset,
  type LectureItem,
  type SubjectAttendanceStat,
} from '../services/bridge';
import {
  buildDisplaySubjects,
  readCombinations,
  saveCombinations,
  type SubjectCombination,
} from '../services/combinations';
import {
  SUBJECT_ICON_OPTIONS,
  getDefaultSubjectIconKey,
  getSubjectIconComponent,
  readSubjectIcons,
  saveSubjectIcons,
  type SubjectIconKey,
} from '../services/subjectIcons';
import type { DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';

type SubjectTab = 'lectures' | 'resources' | 'assignments' | 'quizzes' | 'contests';
type AssignmentFilter = 'all' | 'pending' | 'submitted';
type AttemptFilter = 'all' | 'attempted' | 'missed';

interface AcademicsScreenProps {
  session: AuthSession;
  activeBatch: DegreeBatch | null;
  onSessionExpired: () => void;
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

interface AttendanceStats {
  attended: number;
  total: number;
  pct: number | null;
}

interface AttendanceOdometerProps {
  stats: AttendanceStats;
  loading: boolean;
  label: string;
  isCombined: boolean;
}

function AttendanceOdometer({ stats, loading, label, isCombined }: AttendanceOdometerProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `academics-odo-grad-${uid}`;
  const hasValue = !loading && stats.pct !== null;
  const clamped = hasValue ? Math.max(0, Math.min(100, stats.pct!)) : 0;

  const vbW = 220;
  const vbH = 128;
  const cx = vbW / 2;
  const cy = 108;
  const radius = 80;
  const strokeWidth = 12;
  const arcPath = `M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`;
  const arcLength = Math.PI * radius;
  const dashOffset = arcLength * (1 - clamped / 100);
  const knobAngle = Math.PI * (1 - clamped / 100);
  const knobX = cx + radius * Math.cos(knobAngle);
  const knobY = cy - radius * Math.sin(knobAngle);

  const ticks = Array.from({ length: 21 }, (_, i) => {
    const angle = Math.PI * (1 - i / 20);
    const isMajor = i % 5 === 0;
    const rInner = radius + 10;
    const rOuter = rInner + (isMajor ? 6.5 : 3.5);
    return {
      x1: cx + rInner * Math.cos(angle),
      y1: cy - rInner * Math.sin(angle),
      x2: cx + rOuter * Math.cos(angle),
      y2: cy - rOuter * Math.sin(angle),
      isMajor,
    };
  });

  const caption = loading
    ? 'Loading attendance…'
    : stats.total > 0
      ? `${stats.attended} / ${stats.total} attended`
      : 'No past lectures';

  return (
    <div
      className="academics-odometer"
      role="img"
      aria-label={
        hasValue
          ? `${label} attendance: ${Math.round(clamped)}% (${stats.attended} of ${stats.total})`
          : `${label} attendance: unavailable`
      }
    >
      <div className="academics-odo-gauge">
        <svg viewBox={`0 0 ${vbW} ${vbH}`} className="academics-odo-svg" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--odo-start)" />
              <stop offset="58%" stopColor="var(--odo-mid)" />
              <stop offset="100%" stopColor="var(--odo-end)" />
            </linearGradient>
          </defs>

          {ticks.map((t, idx) => (
            <line
              key={idx}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              strokeWidth={t.isMajor ? 1.4 : 0.95}
              className="academics-odo-tick"
            />
          ))}

          <path
            d={arcPath}
            fill="none"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            className="academics-odo-track"
          />

          <motion.path
            d={arcPath}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={arcLength}
            initial={false}
            animate={{ strokeDashoffset: dashOffset, opacity: clamped > 0 ? 1 : 0 }}
            transition={FLUID_SPRING}
          />

          <motion.circle
            r={4}
            className="academics-odo-knob"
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

        <div className="academics-odo-readout">
          {hasValue ? (
            <>
              <span className="academics-odo-num">{Math.round(clamped)}</span>
              <span className="academics-odo-unit">%</span>
            </>
          ) : (
            <span className="academics-odo-num">{loading ? '--' : '—'}</span>
          )}
        </div>
      </div>

      <div className="academics-odo-meta">
        <span className="academics-odo-label">
          {isCombined ? 'Combined attendance' : 'Attendance'}
        </span>
        <span className="academics-odo-ratio">{caption}</span>
      </div>
    </div>
  );
}

export function AcademicsScreen({
  session,
  activeBatch,
  onSessionExpired,
}: AcademicsScreenProps) {
  const subjects = activeBatch?.subjects ?? [];
  const [combinations, setCombinations] = useState<SubjectCombination[]>(() =>
    activeBatch ? readCombinations(activeBatch.hash) : []
  );

  const displaySubjects = useMemo(
    () => buildDisplaySubjects(subjects, combinations),
    [subjects, combinations]
  );

  const [selectedItemId, setSelectedItemId] = useState<string | null>(
    displaySubjects[0]?.id ?? null
  );
  const [activeTab, setActiveTab] = useState<SubjectTab>('lectures');
  const [assignmentFilter, setAssignmentFilter] = useState<AssignmentFilter>('all');
  const [selectedAssignment, setSelectedAssignment] =
    useState<SelectedAssignmentTarget | null>(null);
  const [selectedQuiz, setSelectedQuiz] = useState<SelectedQuizTarget | null>(null);
  const [selectedLecture, setSelectedLecture] = useState<LectureItem | null>(null);
  const [downloadingAssets, setDownloadingAssets] = useState<Record<string, boolean>>({});
  const [downloadedAssets, setDownloadedAssets] = useState<Record<string, string>>({});
  const [assetError, setAssetError] = useState<string | null>(null);

  const [combineOpen, setCombineOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftHashes, setDraftHashes] = useState<string[]>([]);
  const [nameFocused, setNameFocused] = useState(false);

  const [lectures, setLectures] = useState<LectureItem[] | null>(null);
  const [subjectStats, setSubjectStats] = useState<Map<string, SubjectAttendanceStat> | null>(null);
  const [assignments, setAssignments] = useState<AssignmentItem[] | null>(null);
  const [loadingLectures, setLoadingLectures] = useState(false);
  const [loadingStats, setLoadingStats] = useState(false);
  const [loadingAssignments, setLoadingAssignments] = useState(false);
  const [quizFilter, setQuizFilter] = useState<AttemptFilter>('all');
  const [contestFilter, setContestFilter] = useState<AttemptFilter>('all');
  const [assignmentSearch, setAssignmentSearch] = useState('');
  const [quizSearch, setQuizSearch] = useState('');

  const [assessments, setAssessments] = useState<AssessmentItem[] | null>(null);
  const [contests, setContests] = useState<ContestItem[] | null>(null);
  const [loadingQuizzes, setLoadingQuizzes] = useState(false);
  const [loadingContests, setLoadingContests] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lecturesRetryKey, setLecturesRetryKey] = useState(0);
  const [statsRetryKey, setStatsRetryKey] = useState(0);
  const [tabRetryKey, setTabRetryKey] = useState(0);
  const [failedAsset, setFailedAsset] = useState<LectureAsset | null>(null);

  const [iconOverrides, setIconOverrides] = useState<Record<string, SubjectIconKey>>(() =>
    activeBatch ? readSubjectIcons(activeBatch.hash) : {}
  );
  const [iconPicker, setIconPicker] = useState<{
    itemId: string;
    name: string;
    top: number;
    left: number;
    hasOverride: boolean;
  } | null>(null);
  const iconPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const loaded = activeBatch ? readCombinations(activeBatch.hash) : [];
    setCombinations(loaded);
    setIconOverrides(activeBatch ? readSubjectIcons(activeBatch.hash) : {});
    setIconPicker(null);
    const items = buildDisplaySubjects(activeBatch?.subjects ?? [], loaded);
    setSelectedItemId(items[0]?.id ?? null);
    setSelectedLecture(null);
    setSelectedAssignment(null);
    setSelectedQuiz(null);
    setDownloadedAssets({});
    setAssetError(null);
    setFailedAsset(null);
    setLectures(null);
    setSubjectStats(null);
    setAssignments(null);
    setAssessments(null);
    setContests(null);
    setError(null);
    setCombineOpen(false);
    setDraftName('');
    setDraftHashes([]);
    setAssignmentSearch('');
    setQuizSearch('');
  }, [activeBatch]);

  useEffect(() => {
    if (!displaySubjects.some((item) => item.id === selectedItemId)) {
      setSelectedItemId(displaySubjects[0]?.id ?? null);
    }
  }, [displaySubjects, selectedItemId]);

  useEffect(() => {
    setSelectedLecture(null);
    setAssetError(null);
  }, [selectedItemId, activeTab]);

  useEffect(() => {
    if (!combineOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setCombineOpen(false);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [combineOpen]);

  useEffect(() => {
    if (!iconPicker) return;
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (
        iconPopoverRef.current &&
        target &&
        !iconPopoverRef.current.contains(target) &&
        !target.closest('.acad-icon-trigger')
      ) {
        setIconPicker(null);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setIconPicker(null);
    }
    function handleClose() {
      setIconPicker(null);
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleClose);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleClose);
    };
  }, [iconPicker]);

  function handleSelectSubjectIcon(itemId: string, key: SubjectIconKey) {
    setIconOverrides((prev) => {
      const next = { ...prev, [itemId]: key };
      if (activeBatch) saveSubjectIcons(activeBatch.hash, next);
      return next;
    });
    setIconPicker(null);
  }

  function handleResetSubjectIcon(itemId: string) {
    setIconOverrides((prev) => {
      if (!(itemId in prev)) return prev;
      const next = { ...prev };
      delete next[itemId];
      if (activeBatch) saveSubjectIcons(activeBatch.hash, next);
      return next;
    });
    setIconPicker(null);
  }

  useEffect(() => {
    if (!activeBatch) return;

    let cancelled = false;
    setLoadingLectures(true);
    setError(null);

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
        setError(formatDisplayError(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingLectures(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeBatch, session.access_token, lecturesRetryKey, onSessionExpired]);

  useEffect(() => {
    if (!activeBatch || activeBatch.subjects.length === 0) {
      setSubjectStats(new Map());
      setLoadingStats(false);
      return;
    }

    let cancelled = false;
    setLoadingStats(true);

    const hashes = activeBatch.subjects.map((s) => s.hash);
    fetchSubjectStats(session.access_token, hashes)
      .then((list) => {
        if (cancelled) return;
        const next = new Map<string, SubjectAttendanceStat>();
        for (const item of list) {
          next.set(item.hash, item);
        }
        setSubjectStats(next);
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
        if (!cancelled) setLoadingStats(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeBatch, session.access_token, statsRetryKey, onSessionExpired]);

  useEffect(() => {
    if (!activeBatch) return;

    let cancelled = false;
    setError(null);

    if (activeTab === 'assignments' && assignments === null) {
      setLoadingAssignments(true);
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
          setError(formatDisplayError(err));
        })
        .finally(() => {
          if (!cancelled) setLoadingAssignments(false);
        });
    } else if (activeTab === 'quizzes' && assessments === null) {
      setLoadingQuizzes(true);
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
          setError(formatDisplayError(err));
        })
        .finally(() => {
          if (!cancelled) setLoadingQuizzes(false);
        });
    } else if (activeTab === 'contests' && contests === null) {
      setLoadingContests(true);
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
          setError(formatDisplayError(err));
        })
        .finally(() => {
          if (!cancelled) setLoadingContests(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    activeBatch,
    session.access_token,
    assignments,
    assessments,
    contests,
    tabRetryKey,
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

  const selectedItem =
    displaySubjects.find((s) => s.id === selectedItemId) ?? displaySubjects[0] ?? null;

  const claimedHashes = useMemo(
    () => new Set(combinations.flatMap((c) => c.subjectHashes)),
    [combinations]
  );

  const availableToCombine = useMemo(
    () => subjects.filter((s) => !claimedHashes.has(s.hash)),
    [subjects, claimedHashes]
  );

  const selectedDraftMembers = useMemo(
    () => subjects.filter((s) => draftHashes.includes(s.hash)),
    [subjects, draftHashes]
  );

  const draftFallbackName = selectedDraftMembers.map((m) => m.name).join(' + ');
  const canCreateCombo = draftHashes.length >= 2;
  const railProgress = draftName.trim()
    ? 1
    : nameFocused
      ? Math.max(0.28, Math.min(1, draftHashes.length / 2))
      : Math.min(1, draftHashes.length / 2);

  function toggleDraftHash(hash: string) {
    setDraftHashes((prev) =>
      prev.includes(hash) ? prev.filter((h) => h !== hash) : [...prev, hash]
    );
  }

  function handleModalPointerMove(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    e.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--spot-opacity', '1');
  }

  function handleModalPointerLeave(e: React.MouseEvent<HTMLDivElement>) {
    e.currentTarget.style.setProperty('--spot-opacity', '0.6');
  }

  function handleCtaPointerMove(e: React.MouseEvent<HTMLButtonElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    e.currentTarget.style.setProperty('--bx', `${x.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--by', `${y.toFixed(1)}%`);
  }

  function handleCreateCombination() {
    if (!activeBatch || draftHashes.length < 2) return;
    const name = draftName.trim() || draftFallbackName;
    const nextCombo: SubjectCombination = {
      id: `combo-${Date.now()}`,
      name,
      subjectHashes: draftHashes,
    };
    const nextList = [...combinations, nextCombo];
    setCombinations(nextList);
    saveCombinations(activeBatch.hash, nextList);
    setSelectedItemId(nextCombo.id);
    setDraftName('');
    setDraftHashes([]);
    setNameFocused(false);
    setCombineOpen(false);
  }

  function handleRemoveCombination(id: string) {
    if (!activeBatch) return;
    const nextList = combinations.filter((c) => c.id !== id);
    setCombinations(nextList);
    saveCombinations(activeBatch.hash, nextList);
  }

  const subjectLectures = useMemo(() => {
    if (!lectures || !selectedItem) return [];
    const hashSet = new Set(selectedItem.hashes);
    return lectures.filter((l) => hashSet.has(l.course.hash));
  }, [lectures, selectedItem]);

  const attendanceBySubjectHash = useMemo(() => {
    const map = new Map<string, AttendanceStats>();
    if (!subjectStats) return map;
    for (const [hash, stat] of subjectStats) {
      map.set(hash, {
        attended: stat.attended,
        total: stat.held,
        pct: stat.held > 0 ? (stat.attended / stat.held) * 100 : null,
      });
    }
    return map;
  }, [subjectStats]);

  const attendanceByDisplayId = useMemo(() => {
    const map = new Map<string, AttendanceStats>();
    if (!subjectStats) return map;
    for (const item of displaySubjects) {
      let attended = 0;
      let total = 0;
      for (const hash of item.hashes) {
        const stats = attendanceBySubjectHash.get(hash);
        if (stats) {
          attended += stats.attended;
          total += stats.total;
        }
      }
      map.set(item.id, {
        attended,
        total,
        pct: total > 0 ? (attended / total) * 100 : null,
      });
    }
    return map;
  }, [subjectStats, displaySubjects, attendanceBySubjectHash]);

  const selectedAttendance: AttendanceStats = selectedItem
    ? attendanceByDisplayId.get(selectedItem.id) ?? { attended: 0, total: 0, pct: null }
    : { attended: 0, total: 0, pct: null };

  const selectedBreakdown = useMemo(() => {
    if (!selectedItem || !selectedItem.isCombined || !subjectStats) return [];
    return selectedItem.hashes.map((hash) => {
      const member = subjects.find((s) => s.hash === hash);
      const stats = attendanceBySubjectHash.get(hash) ?? {
        attended: 0,
        total: 0,
        pct: null,
      };
      return {
        hash,
        name: member?.name ?? hash,
        stats,
      };
    });
  }, [selectedItem, subjectStats, subjects, attendanceBySubjectHash]);

  const subjectResources = useMemo(() => {
    return subjectLectures.flatMap((lec) =>
      getValidAssets(lec).map((asset) => ({
        key: `${lec.hash}-${asset.hash}`,
        asset,
        lectureTitle: lec.title,
        courseName: lec.course.short_display_name || lec.course.title,
        lectureDate: lec.start_timestamp,
      }))
    );
  }, [subjectLectures]);

  const subjectAssignments = useMemo(() => {
    if (!assignments || !selectedItem) return [];
    const hashSet = new Set(selectedItem.hashes);
    const rows = assignments
      .filter((a) => hashSet.has(a.course.hash))
      .map((a) => {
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
          courseName: a.course.short_display_name || a.course.title,
          title: a.title,
          deadline,
          completed,
          solvedCount,
          totalCount,
          earned,
          total,
          questions,
        };
      });

    const filteredByTab =
      assignmentFilter === 'pending'
        ? rows.filter((r) => !r.completed)
        : assignmentFilter === 'submitted'
          ? rows.filter((r) => r.completed)
          : rows;
    const query = assignmentSearch.trim().toLowerCase();
    if (!query) return filteredByTab;
    return filteredByTab.filter(
      (r) =>
        r.title.toLowerCase().includes(query) ||
        r.courseName.toLowerCase().includes(query) ||
        r.questions.some((q) => q.question_title.toLowerCase().includes(query))
    );
  }, [assignments, selectedItem, assignmentFilter, assignmentSearch]);

  const subjectQuizzes = useMemo(() => {
    if (!assessments || !selectedItem) return [];
    const hashSet = new Set(selectedItem.hashes);
    const rows = assessments.filter((q) => hashSet.has(q.course.hash));
    const filteredByTab =
      quizFilter === 'attempted'
        ? rows.filter((q) => Boolean(q.course_user_assessment_mapping?.completed))
        : quizFilter === 'missed'
          ? rows.filter((q) => !q.course_user_assessment_mapping?.completed)
          : rows;
    const query = quizSearch.trim().toLowerCase();
    if (!query) return filteredByTab;
    return filteredByTab.filter((q) => {
      const courseName = (q.course.short_display_name || q.course.title || '').toLowerCase();
      return q.title.toLowerCase().includes(query) || courseName.includes(query);
    });
  }, [assessments, selectedItem, quizFilter, quizSearch]);

  const subjectContests = useMemo(() => {
    if (!contests || !selectedItem) return [];
    const hashSet = new Set(selectedItem.hashes);
    const toMs = (val?: string | null) => {
      if (!val) return 0;
      if (/^\d+$/.test(val)) {
        const n = Number(val);
        return n > 1e12 ? n : n * 1000;
      }
      const parsed = Date.parse(val);
      return Number.isNaN(parsed) ? 0 : parsed;
    };

    const sorted = contests
      .filter((c) => hashSet.has(c.course_hash))
      .sort((a, b) => toMs(b.date) - toMs(a.date));

    if (contestFilter === 'attempted') return sorted.filter((c) => c.attempted);
    if (contestFilter === 'missed') return sorted.filter((c) => !c.attempted);
    return sorted;
  }, [contests, selectedItem, contestFilter]);

  return (
    <main className="academics-shell acad-shell">
      <aside className="acad-sidebar" aria-label="Subjects">
        <div className="acad-sidebar-head">
          <div className="acad-sidebar-copy">
            <span className="acad-sidebar-title">Subjects</span>
            <span className="acad-sidebar-count">
              {displaySubjects.length} {combinations.length > 0 ? 'groups' : 'enrolled'}
            </span>
          </div>
          {subjects.length >= 2 && (
            <button
              type="button"
              className="academics-combine-btn pressable"
              onClick={() => setCombineOpen(true)}
            >
              <Layers size={13} />
              <span>Combine</span>
            </button>
          )}
        </div>

        <nav
          className="acad-subject-list"
          aria-label="Enrolled subjects"
          onScroll={() => {
            if (iconPicker) setIconPicker(null);
          }}
        >
          {displaySubjects.map((item) => {
            const isSelected = item.id === selectedItem?.id;
            const itemStats = subjectStats ? attendanceByDisplayId.get(item.id) : null;
            const defaultIconKey = getDefaultSubjectIconKey(item.name, item.isCombined);
            const hasOverride = item.id in iconOverrides;
            const resolvedIconKey = iconOverrides[item.id] ?? defaultIconKey;
            const SubjectIcon = getSubjectIconComponent(resolvedIconKey);
            const isPickerOpen = iconPicker?.itemId === item.id;

            return (
              <div
                key={item.id}
                className={`acad-subject-item${isSelected ? ' is-active' : ''}${item.isCombined ? ' is-combined' : ''}`}
              >
                {isSelected && (
                  <motion.span
                    layoutId="academics-sidebar-active"
                    className="acad-subject-active-pill"
                    transition={TACTILE_SPRING}
                  />
                )}
                <button
                  type="button"
                  className={`acad-icon-trigger${isPickerOpen ? ' is-open' : ''}`}
                  aria-label={`Change icon for ${item.name}`}
                  aria-haspopup="dialog"
                  aria-expanded={isPickerOpen}
                  title="Change icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isPickerOpen) {
                      setIconPicker(null);
                      return;
                    }
                    const rect = e.currentTarget.getBoundingClientRect();
                    const top = Math.max(12, Math.min(rect.top - 8, window.innerHeight - 236));
                    const left = Math.max(12, Math.min(rect.right + 12, window.innerWidth - 236));
                    setIconPicker({
                      itemId: item.id,
                      name: item.name,
                      top,
                      left,
                      hasOverride,
                    });
                  }}
                >
                  <SubjectIcon size={16} strokeWidth={isSelected ? 2 : 1.7} />
                </button>

                <button
                  type="button"
                  className="acad-subject-select"
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => setSelectedItemId(item.id)}
                >
                  <div className="acad-subject-row">
                    <span className="acad-subject-title-text">{item.name}</span>
                    {itemStats && (
                      <span className="acad-subject-pct">
                        {itemStats.pct !== null ? `${Math.round(itemStats.pct)}%` : '—'}
                      </span>
                    )}
                  </div>
                  {item.isCombined && (
                    <span className="acad-subject-sub">{item.fullName}</span>
                  )}
                </button>
              </div>
            );
          })}
        </nav>

        <AnimatePresence>
          {iconPicker && (
            <motion.div
              ref={iconPopoverRef}
              role="dialog"
              aria-label={`Choose icon for ${iconPicker.name}`}
              className="acad-icon-popover"
              style={{ top: iconPicker.top, left: iconPicker.left }}
              initial={{ opacity: 0, scale: 0.95, x: -4 }}
              animate={{ opacity: 1, scale: 1, x: 0 }}
              exit={{ opacity: 0, scale: 0.95, x: -4 }}
              transition={TACTILE_SPRING}
            >
              <div className="acad-icon-popover-head">
                <div className="acad-icon-popover-left">
                  <button
                    type="button"
                    className="acad-icon-back-btn pressable"
                    aria-label="Close icon picker"
                    onClick={() => setIconPicker(null)}
                  >
                    <ArrowLeft size={11} />
                    <span>Back</span>
                  </button>
                  <span className="acad-icon-popover-label">Icon</span>
                </div>
                {iconPicker.hasOverride && (
                  <button
                    type="button"
                    className="acad-icon-reset-btn"
                    onClick={() => handleResetSubjectIcon(iconPicker.itemId)}
                  >
                    Reset
                  </button>
                )}
              </div>
              <div className="acad-icon-grid">
                {SUBJECT_ICON_OPTIONS.map(({ key, label, Icon }) => {
                  const currentItem = displaySubjects.find((s) => s.id === iconPicker.itemId);
                  const activeKey = currentItem
                    ? iconOverrides[currentItem.id] ??
                      getDefaultSubjectIconKey(currentItem.name, currentItem.isCombined)
                    : null;
                  const isCurrent = key === activeKey;
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`acad-icon-option pressable${isCurrent ? ' is-selected' : ''}`}
                      title={label}
                      aria-label={label}
                      aria-pressed={isCurrent}
                      onClick={() => handleSelectSubjectIcon(iconPicker.itemId, key)}
                    >
                      <Icon size={16} strokeWidth={1.8} />
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </aside>

      <section className="academics-main">
        {!selectedItem ? (
          <div className="detail-empty">No subjects available for this semester.</div>
        ) : (
          <div className="academics-content">
            <header className="academics-header academics-hero">
              <div className="academics-hero-copy">
                <span className="academics-hero-kicker">
                  {selectedItem.isCombined ? 'COMBINED GROUP' : 'SUBJECT'}
                </span>
                <h1 className="home-greeting">{selectedItem.name}</h1>
                {selectedItem.fullName && selectedItem.fullName !== selectedItem.name && (
                  <p className="home-meta">{selectedItem.fullName}</p>
                )}

                {selectedItem.isCombined && selectedBreakdown.length > 0 && (
                  <div className="academics-breakdown" aria-label="Attendance by course">
                    {selectedBreakdown.map((member) => (
                      <div key={member.hash} className="academics-breakdown-chip">
                        <span className="academics-breakdown-name">{member.name}</span>
                        <span className="academics-breakdown-stat">
                          {member.stats.total > 0
                            ? `${member.stats.attended}/${member.stats.total} · ${Math.round(member.stats.pct ?? 0)}%`
                            : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <AttendanceOdometer
                stats={selectedAttendance}
                loading={loadingStats && !subjectStats}
                label={selectedItem.name}
                isCombined={selectedItem.isCombined}
              />
            </header>

            <div className="academics-tabs" role="tablist" aria-label="Subject sections">
              {(
                [
                  { id: 'lectures', label: 'Lectures' },
                  { id: 'resources', label: 'Notes & Resources' },
                  { id: 'assignments', label: 'Assignments' },
                  { id: 'quizzes', label: 'Quizzes' },
                  { id: 'contests', label: 'Contests' },
                ] as const
              ).map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`academics-tab${isActive ? ' is-active' : ''}`}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="academics-tab-pill"
                        className="academics-tab-indicator"
                        transition={TACTILE_SPRING}
                      />
                    )}
                    <span className="academics-tab-label">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {error && (
              <ErrorBanner
                message={error}
                retrying={
                  loadingLectures ||
                  loadingStats ||
                  loadingAssignments ||
                  loadingQuizzes ||
                  loadingContests
                }
                onRetry={() => {
                  if (lectures === null) setLecturesRetryKey((k) => k + 1);
                  if (subjectStats === null) setStatsRetryKey((k) => k + 1);
                  setTabRetryKey((k) => k + 1);
                }}
              />
            )}

            <AnimatePresence mode="wait" initial={false}>
              {activeTab === 'lectures' && (
                <motion.div
                  key="tab-lectures"
                  className="academics-pane"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={FLUID_SPRING}
                >
                  <div className="detail-toolbar">
                    <div className="lecture-legend">
                      <span className="lecture-legend-item is-video">Recording</span>
                      <span className="lecture-legend-item is-assets">Assets</span>
                      <span className="lecture-legend-item is-both">Recording &amp; Assets</span>
                    </div>
                    <span className="detail-count">{subjectLectures.length} lectures</span>
                  </div>

                  <div className={`lectures-split${selectedLecture ? ' is-split' : ''}`}>
                    <div className="detail-table">
                      <div className="detail-table-head detail-cols-lectures">
                        <span>LECTURE</span>
                        <span>DATE</span>
                        <span>STATUS</span>
                      </div>
                      {loadingLectures && !lectures ? (
                        <div className="detail-empty">Loading lectures...</div>
                      ) : subjectLectures.length === 0 ? (
                        <div className="detail-empty">No lectures found for this subject.</div>
                      ) : (
                        subjectLectures.map((lec) => {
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
                                {(selectedItem.isCombined || hasAssets) && (
                                  <span className="detail-row-sub">
                                    {selectedItem.isCombined
                                      ? lec.course.short_display_name || lec.course.title
                                      : ''}
                                    {selectedItem.isCombined && hasAssets ? ' · ' : ''}
                                    {hasAssets
                                      ? `${assets.length} file${assets.length > 1 ? 's' : ''}`
                                      : ''}
                                  </span>
                                )}
                              </div>
                              <span className="detail-cell-muted">
                                {formatShortDate(lec.start_timestamp)}
                              </span>
                              <span
                                className={`detail-status${isPresent ? ' is-good' : ' is-missed'}`}
                              >
                                {lec.attendance_waived
                                  ? 'WAIVED'
                                  : isPresent
                                    ? 'ATTENDED'
                                    : 'ABSENT'}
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
                                {selectedLecture.course.short_display_name || selectedItem.name}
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

              {activeTab === 'resources' && (
                <motion.div
                  key="tab-resources"
                  className="academics-pane"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={FLUID_SPRING}
                >
                  <div className="detail-toolbar">
                    <span className="detail-count">{subjectResources.length} resources</span>
                  </div>

                  {assetError && (
                    <ErrorBanner
                      message={assetError}
                      onRetry={
                        failedAsset ? () => handleAssetAction(failedAsset) : undefined
                      }
                    />
                  )}

                  {loadingLectures && !lectures ? (
                    <div className="detail-table">
                      <div className="detail-empty">Loading resources...</div>
                    </div>
                  ) : subjectResources.length === 0 ? (
                    <div className="detail-table">
                      <div className="detail-empty">No notes or resources available for this subject.</div>
                    </div>
                  ) : (
                    <div className="detail-table">
                      <div className="detail-table-head academics-cols-resources">
                        <span>RESOURCE</span>
                        <span>DATE</span>
                        <span>DOWNLOAD</span>
                      </div>
                      {subjectResources.map((item) => {
                        const name = getAssetName(item.asset);
                        const size = formatFileSize(item.asset.file_size_in_bytes);
                        const isUpload = Boolean(item.asset.user_upload?.url);
                        const isDownloading = Boolean(downloadingAssets[item.asset.hash]);
                        const isSaved = Boolean(downloadedAssets[item.asset.hash]);
                        const meta = isDownloading
                          ? 'Downloading...'
                          : isSaved
                            ? 'Saved to Downloads · Click to reveal'
                            : !isUpload
                              ? 'External link'
                              : size;

                        return (
                          <button
                            key={item.key}
                            type="button"
                            disabled={isDownloading}
                            className="detail-table-row detail-row-btn academics-cols-resources academics-resource-link"
                            onClick={() => handleAssetAction(item.asset)}
                          >
                            <div className="detail-cell-main">
                              <span className="detail-row-title">{name}</span>
                              <span className="detail-row-sub">
                                {selectedItem.isCombined ? `${item.courseName} · ` : ''}
                                {item.lectureTitle}
                                {meta ? ` · ${meta}` : ''}
                              </span>
                            </div>
                            <span className="detail-cell-muted">
                              {formatShortDate(item.lectureDate)}
                            </span>
                            <span className={`academics-dl-pill${isSaved ? ' is-saved' : ''}`}>
                              {isDownloading ? (
                                <Loader2 size={14} className="lecture-asset-dl is-spinning" />
                              ) : isSaved ? (
                                <Check size={14} />
                              ) : !isUpload ? (
                                <ExternalLink size={14} />
                              ) : (
                                <Download size={14} />
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </motion.div>
              )}

              {activeTab === 'assignments' && (
                <motion.div
                  key="tab-assignments"
                  className="academics-pane"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={FLUID_SPRING}
                >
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
                          placeholder="Search assignments…"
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
                      <span className="detail-count">{subjectAssignments.length} assignments</span>
                    </div>
                  </div>

                  <div className="detail-table">
                    <div className="detail-table-head detail-cols-assignments">
                      <span>ASSIGNMENT</span>
                      <span>DUE DATE</span>
                      <span>STATUS</span>
                      <span>SCORE</span>
                    </div>
                    {loadingAssignments && !assignments ? (
                      <div className="detail-empty">Loading assignments...</div>
                    ) : subjectAssignments.length === 0 ? (
                      <div className="detail-empty">
                        {assignmentSearch.trim()
                          ? `No assignments match "${assignmentSearch.trim()}".`
                          : 'No assignments found for this subject.'}
                      </div>
                    ) : (
                      subjectAssignments.map((row) => (
                        <button
                          key={row.hash}
                          type="button"
                          className="detail-table-row detail-row-btn detail-cols-assignments"
                          onClick={() =>
                            setSelectedAssignment({
                              courseHash: row.courseHash,
                              assignmentHash: row.hash,
                              title: row.title,
                              courseName: row.courseName,
                              backLabel: 'Back to Assignments',
                            })
                          }
                        >
                          <div className="detail-cell-main">
                            <span className="detail-row-title">
                              {row.title}
                              <ChevronRight size={13} className="detail-inline-icon" />
                            </span>
                            {(selectedItem.isCombined || row.totalCount > 0) && (
                              <span className="detail-row-sub">
                                {selectedItem.isCombined ? row.courseName : ''}
                                {selectedItem.isCombined && row.totalCount > 0 ? ' · ' : ''}
                                {row.totalCount > 0
                                  ? `${row.solvedCount}/${row.totalCount} solved`
                                  : ''}
                              </span>
                            )}
                          </div>
                          <span className="detail-cell-muted">{formatShortDate(row.deadline)}</span>
                          <span
                            className={`detail-status${row.completed ? ' is-good' : ' is-pending'}`}
                          >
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

              {activeTab === 'quizzes' && (
                <motion.div
                  key="tab-quizzes"
                  className="academics-pane"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={FLUID_SPRING}
                >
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
                      <span className="detail-count">{subjectQuizzes.length} quizzes</span>
                    </div>
                  </div>

                  <div className="detail-table">
                    <div className="detail-table-head detail-cols-assignments">
                      <span>QUIZ</span>
                      <span>DATE</span>
                      <span>STATUS</span>
                      <span>SCORE</span>
                    </div>
                    {loadingQuizzes && !assessments ? (
                      <div className="detail-empty">Loading quizzes...</div>
                    ) : subjectQuizzes.length === 0 ? (
                      <div className="detail-empty">
                        {quizSearch.trim()
                          ? `No quizzes match "${quizSearch.trim()}".`
                          : 'No quizzes found for this subject.'}
                      </div>
                    ) : (
                      subjectQuizzes.map((q) => {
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
                              {selectedItem.isCombined && (
                                <span className="detail-row-sub">
                                  {q.course.short_display_name || q.course.title}
                                </span>
                              )}
                            </div>
                            <span className="detail-cell-muted">
                              {formatShortDate(q.start_timestamp || q.end_timestamp)}
                            </span>
                            <span
                              className={`detail-status${attempted ? ' is-good' : ' is-missed'}`}
                            >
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

              {activeTab === 'contests' && (
                <motion.div
                  key="tab-contests"
                  className="academics-pane"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={FLUID_SPRING}
                >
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
                    <span className="detail-count">{subjectContests.length} contests</span>
                  </div>

                  <div className="detail-table">
                    <div className="detail-table-head detail-cols-assignments">
                      <span>CONTEST</span>
                      <span>DATE</span>
                      <span>STATUS</span>
                      <span>SCORE</span>
                    </div>
                    {loadingContests && !contests ? (
                      <div className="detail-empty">Loading contests...</div>
                    ) : subjectContests.length === 0 ? (
                      <div className="detail-empty">No contests found for this subject.</div>
                    ) : (
                      subjectContests.map((c) => (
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
                              {selectedItem.isCombined ? `${c.course_name} · ` : ''}
                              {c.kind === 'quiz' ? 'Quiz Contest' : 'Coding Contest'}
                            </span>
                          </div>
                          <span className="detail-cell-muted">{formatShortDate(c.date)}</span>
                          <span
                            className={`detail-status${c.attempted ? ' is-good' : ' is-missed'}`}
                          >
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
            </AnimatePresence>
          </div>
        )}
      </section>

      <AnimatePresence>
        {combineOpen && (
          <motion.div
            className="combine-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setCombineOpen(false);
            }}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Combine subjects"
              className="combine-modal"
              onMouseMove={handleModalPointerMove}
              onMouseLeave={handleModalPointerLeave}
              initial={{ opacity: 0, y: 14, scale: 0.968, filter: 'blur(8px)' }}
              animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: 10, scale: 0.972, filter: 'blur(6px)' }}
              transition={FLUID_SPRING}
            >
              <div className="combine-modal-head">
                <div className="combine-modal-copy">
                  <span className="combine-kicker">WORKSPACE</span>
                  <h2 className="combine-modal-title">Combine Subjects</h2>
                  <p className="combine-modal-sub">
                    Merge theory and lab courses into one quiet view.
                  </p>
                </div>
                <div className="combine-head-actions">
                  <button
                    type="button"
                    className="combine-back-btn pressable"
                    onClick={() => setCombineOpen(false)}
                  >
                    <ArrowLeft size={12} />
                    <span>Back</span>
                  </button>
                  <button
                    type="button"
                    className="combine-close-btn pressable"
                    aria-label="Close combine subjects dialog"
                    onClick={() => setCombineOpen(false)}
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>

              <div className="combine-body">
                <AnimatePresence initial={false}>
                  {combinations.length > 0 && (
                    <motion.div
                      key="existing-combos"
                      className="combine-section"
                      layout
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={FLUID_SPRING}
                    >
                      <div className="combine-section-head">
                        <span className="combine-section-label">Active groups</span>
                        <span className="combine-section-count">{combinations.length}</span>
                      </div>
                      <div className="combine-existing-list">
                        <AnimatePresence initial={false}>
                          {combinations.map((combo) => {
                            const memberNames = combo.subjectHashes
                              .map((h) => subjects.find((s) => s.hash === h)?.name)
                              .filter(Boolean)
                              .join(' + ');
                            return (
                              <motion.div
                                key={combo.id}
                                layout
                                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, x: -12, scale: 0.96 }}
                                transition={TACTILE_SPRING}
                                className="combine-existing-row"
                              >
                                <div className="combine-existing-copy">
                                  <span className="combine-existing-name">
                                    <span className="academics-combined-dot" aria-hidden="true" />
                                    <span>{combo.name}</span>
                                  </span>
                                  <span className="combine-existing-members">{memberNames}</span>
                                </div>
                                <button
                                  type="button"
                                  className="combine-remove-btn pressable"
                                  title="Uncombine group"
                                  aria-label={`Uncombine ${combo.name}`}
                                  onClick={() => handleRemoveCombination(combo.id)}
                                >
                                  <X size={13} />
                                </button>
                              </motion.div>
                            );
                          })}
                        </AnimatePresence>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="combine-divider" aria-hidden="true" />

                <div className="combine-section">
                  <div className="combine-section-head">
                    <span className="combine-section-label">New group</span>
                    {availableToCombine.length >= 2 && (
                      <span
                        className={`combine-section-count${canCreateCombo ? ' is-ready' : ''}`}
                      >
                        {draftHashes.length} selected
                      </span>
                    )}
                  </div>

                  {availableToCombine.length < 2 ? (
                    <p className="combine-empty">
                      Uncombine an existing group to free up two or more subjects.
                    </p>
                  ) : (
                    <>
                      <div className="combine-input-shell">
                        <input
                          type="text"
                          className="combine-input"
                          placeholder={draftFallbackName || 'Group name (optional)'}
                          value={draftName}
                          onFocus={() => setNameFocused(true)}
                          onBlur={() => setNameFocused(false)}
                          onChange={(e) => setDraftName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && canCreateCombo) {
                              e.preventDefault();
                              handleCreateCombination();
                            }
                          }}
                        />
                        <div className="combine-input-rail-track" aria-hidden="true">
                          <motion.div
                            className="combine-input-rail-fill"
                            initial={false}
                            animate={{ scaleX: railProgress }}
                            transition={TACTILE_SPRING}
                          />
                        </div>
                      </div>

                      <div className="combine-pick-list">
                        <AnimatePresence initial={false}>
                          {availableToCombine.map((subj) => {
                            const checked = draftHashes.includes(subj.hash);
                            return (
                              <motion.button
                                key={subj.hash}
                                layout
                                type="button"
                                aria-pressed={checked}
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.96 }}
                                transition={TACTILE_SPRING}
                                className={`combine-pick-row pressable${checked ? ' is-checked' : ''}`}
                                onClick={() => toggleDraftHash(subj.hash)}
                              >
                                <span className="combine-pick-name">{subj.name}</span>
                                <span className={`combine-checkbox${checked ? ' is-checked' : ''}`}>
                                  <AnimatePresence initial={false}>
                                    {checked && (
                                      <motion.span
                                        key="check"
                                        className="combine-checkbox-mark"
                                        initial={{ opacity: 0, scale: 0.45 }}
                                        animate={{ opacity: 1, scale: 1 }}
                                        exit={{ opacity: 0, scale: 0.45 }}
                                        transition={TACTILE_SPRING}
                                      >
                                        <Check size={11} strokeWidth={2.75} />
                                      </motion.span>
                                    )}
                                  </AnimatePresence>
                                </span>
                              </motion.button>
                            );
                          })}
                        </AnimatePresence>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {availableToCombine.length >= 2 && (
                <div className="combine-footer">
                  <div className="combine-preview" aria-live="polite">
                    <AnimatePresence mode="wait" initial={false}>
                      {canCreateCombo ? (
                        <motion.div
                          key="preview-ready"
                          className="combine-preview-chips"
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={TACTILE_SPRING}
                        >
                          <span className="combine-preview-label">
                            {draftName.trim() || draftFallbackName}
                          </span>
                          <span className="combine-preview-meta">
                            {selectedDraftMembers.length} courses merged
                          </span>
                        </motion.div>
                      ) : (
                        <motion.span
                          key="preview-hint"
                          className="combine-preview-hint"
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={TACTILE_SPRING}
                        >
                          Choose at least two subjects to combine.
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>

                  <button
                    type="button"
                    className="combine-cta pressable"
                    disabled={!canCreateCombo}
                    onMouseMove={handleCtaPointerMove}
                    onClick={handleCreateCombination}
                  >
                    <span className="combine-cta-inner">
                      <Layers size={14} />
                      <span>
                        {canCreateCombo
                          ? `Combine ${draftHashes.length} subjects`
                          : 'Combine subjects'}
                      </span>
                    </span>
                  </button>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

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
