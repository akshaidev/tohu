import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Code2,
  Copy,
  ExternalLink,
  History,
  Lightbulb,
  Loader2,
  Lock,
  Moon,
  NotebookPen,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Terminal,
  WrapText,
  XCircle,
} from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import { useAdmin } from './AdminProvider';
import { CodeEditor } from './CodeEditor';
import { SafeRichText, isSafeHttpUrl } from './SafeRichText';
import {
  fetchAllCodingSubmissions,
  fetchCodingPlayground,
  fetchCodingSolution,
  fetchCodingSubmissionDetail,
  fetchLatestCodingSubmission,
  openPlaygroundPopup,
  runCodeJudge0,
  runExpectedOutput,
  saveCodingPlayground,
  submitCodingPlayground,
  unlockCodingHint,
  type CodeRunResult,
  type CodingLatestSubmission,
  type CodingPlaygroundDetail,
  type CodingPlaygroundLanguage,
  type CodingSubmissionDetail,
  type CodingSubmissionSummary,
} from '../services/bridge';
import { formatDisplayError, isUnauthorizedError } from '../services/errors';
import type { AuthSession } from '../services/session';

export interface CodingPlaygroundTarget {
  playgroundHash: string;
  fallbackUrl: string;
  title: string;
  assignmentTitle?: string;
  courseName?: string;
}

interface CodePlaygroundOverlayProps {
  session: AuthSession;
  target: CodingPlaygroundTarget;
  onClose: () => void;
  onSessionExpired: () => void;
  onSubmissionUpdate?: (passedAll: boolean) => void;
}

type LeftTab = 'problem' | 'submissions' | 'hints' | 'solution' | 'notes';
type ConsoleTab = 'input' | 'output' | 'tests';
type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

const CONSOLE_HEADER_HEIGHT = 44;
const CONSOLE_DEFAULT_HEIGHT = 250;
const CONSOLE_MIN_HEIGHT = 120;
const CONSOLE_COLLAPSE_THRESHOLD = 92;
// Critically damped spring: damping ratio 1.0, response 0.3s
// ω = 2π / 0.3 ≈ 20.944 -> k = ω² ≈ 438.65, c = 2ω ≈ 41.89
const CONSOLE_SPRING = {
  type: 'spring' as const,
  stiffness: 438.65,
  damping: 41.89,
  mass: 1,
};

const STATUS_SHORT_MAP: Record<number, string> = {
  1: 'In Queue',
  2: 'Running',
  3: 'Accepted',
  4: 'Wrong Answer',
  5: 'TLE',
  6: 'Compile Error',
  7: 'SIGSEGV',
  8: 'SIGXFSZ',
  9: 'SIGFPE',
  10: 'SIGABRT',
  11: 'Runtime Error',
  12: 'Runtime Error',
  13: 'Internal Error',
  14: 'Exec Error',
  15: 'MLE',
};

function getStatusLabel(statusId: number, fallback?: string): string {
  if (fallback && fallback.trim()) return fallback;
  return STATUS_SHORT_MAP[statusId] ?? 'Unknown';
}

function getStatusTone(statusId: number): 'pass' | 'fail' | 'warn' | 'neutral' {
  if (statusId === 3) return 'pass';
  if (statusId === 1 || statusId === 2) return 'warn';
  if (statusId >= 4) return 'fail';
  return 'neutral';
}

function normalizeOutput(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trimEnd();
}

function formatMemory(kb?: number | null): string | null {
  if (kb === null || kb === undefined || !Number.isFinite(kb)) return null;
  if (kb >= 1024) {
    const mb = kb / 1024;
    const rounded = Math.round(mb * 10) / 10;
    return Number.isInteger(rounded) ? `${Math.round(rounded)} MB` : `${rounded.toFixed(1)} MB`;
  }
  return `${Math.round(kb)} KB`;
}

function formatTime(time?: string | number | null): string | null {
  if (time === null || time === undefined || time === '') return null;
  const num = typeof time === 'number' ? time : Number(time);
  if (!Number.isFinite(num)) return String(time);
  if (num < 1) return `${Math.round(num * 1000)} ms`;
  return `${num.toFixed(2)} s`;
}

function extractSolutionParts(raw: Record<string, unknown> | null): {
  code: string | null;
  editorialHtml: string | null;
  languageText: string | null;
} {
  if (!raw) return { code: null, editorialHtml: null, languageText: null };
  const pickStr = (...keys: string[]): string | null => {
    for (const k of keys) {
      const v = raw[k];
      if (typeof v === 'string' && v.trim()) return v;
    }
    return null;
  };
  const code = pickStr('source_code', 'solution_code', 'code', 'solution');
  const editorialHtml = pickStr('editorial', 'content', 'explanation', 'text', 'description');
  const languageText = pickStr('language_text', 'language');
  return { code, editorialHtml, languageText };
}

function readStoredFontSize(
  key: string,
  fallback: number,
  min: number,
  max: number
): number {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
  } catch {
    return fallback;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function CodePlaygroundOverlay({
  session,
  target,
  onClose,
  onSessionExpired,
  onSubmissionUpdate,
}: CodePlaygroundOverlayProps) {
  const { isAdmin } = useAdmin();
  const [detail, setDetail] = useState<CodingPlaygroundDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [leftTab, setLeftTab] = useState<LeftTab>('problem');
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('input');

  const [languageId, setLanguageId] = useState<number>(71);
  const [code, setCode] = useState('');
  const [stdin, setStdin] = useState('');
  const [scratchpad, setScratchpad] = useState('');
  const [fontSize, setFontSize] = useState(() =>
    readStoredFontSize('tohu_ide_editor_font_size', 13.5, 11, 30)
  );
  const [questionFontSize, setQuestionFontSize] = useState(() =>
    readStoredFontSize('tohu_ide_question_font_size', 16, 13, 28)
  );
  const [ideTheme, setIdeTheme] = useState<'dawn' | 'moonlit'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('tohu_ide_theme');
      if (saved === 'dawn' || saved === 'moonlit') return saved;
      return document.documentElement.dataset.theme === 'moonlit' ? 'moonlit' : 'dawn';
    }
    return 'dawn';
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('tohu_ide_theme', ideTheme);
    } catch {
      // ignore storage errors
    }
  }, [ideTheme]);

  useEffect(() => {
    try {
      window.localStorage.setItem('tohu_ide_editor_font_size', String(fontSize));
    } catch {
      // ignore storage errors
    }
  }, [fontSize]);

  useEffect(() => {
    try {
      window.localStorage.setItem('tohu_ide_question_font_size', String(questionFontSize));
    } catch {
      // ignore storage errors
    }
  }, [questionFontSize]);
  const [tabSize, setTabSize] = useState<2 | 4>(4);
  const [wordWrap, setWordWrap] = useState(false);
  const [showWrapperCode, setShowWrapperCode] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsWrapRef = useRef<HTMLDivElement>(null);

  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveFaded, setSaveFaded] = useState(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  const lastSavedAtRef = useRef<number | null>(null);
  const lastSavedSnapshotRef = useRef<string>('');
  const draftsByLangRef = useRef<Record<number, string>>({});
  const unmountedRef = useRef(false);

  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<CodeRunResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const [loadingExpected, setLoadingExpected] = useState(false);
  const [expectedResult, setExpectedResult] = useState<CodeRunResult | null>(null);
  const [expectedError, setExpectedError] = useState<string | null>(null);
  const [showExpectedSplit, setShowExpectedSplit] = useState(false);
  const expectedForStdinRef = useRef<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [pollingSubmission, setPollingSubmission] = useState(false);
  const [latestSubmission, setLatestSubmission] = useState<CodingLatestSubmission | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [submissions, setSubmissions] = useState<CodingSubmissionSummary[]>([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [selectedSubHash, setSelectedSubHash] = useState<string | null>(null);
  const [selectedSubDetail, setSelectedSubDetail] = useState<CodingSubmissionDetail | null>(null);
  const [loadingSubDetail, setLoadingSubDetail] = useState(false);

  const [unlockingHintHash, setUnlockingHintHash] = useState<string | null>(null);
  const [hintError, setHintError] = useState<string | null>(null);

  const [solutionData, setSolutionData] = useState<Record<string, unknown> | null>(null);
  const [loadingSolution, setLoadingSolution] = useState(false);
  const [solutionError, setSolutionError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Split pane state
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const rightPaneRef = useRef<HTMLDivElement | null>(null);
  const vDragRef = useRef<{ pointerId: number; grabOffset: number } | null>(null);
  const hDragRef = useRef<{ pointerId: number; grabOffset: number } | null>(null);
  const [splitPct, setSplitPct] = useState(42);
  const [consoleHeight, setConsoleHeight] = useState(CONSOLE_DEFAULT_HEIGHT);
  const [consoleCollapsed, setConsoleCollapsed] = useState(false);
  const [draggingSplit, setDraggingSplit] = useState<'v' | 'h' | null>(null);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  useEffect(() => {
    if (!isAdmin) {
      setShowWrapperCode(false);
    }
  }, [isAdmin]);

  const currentLang = useMemo<CodingPlaygroundLanguage | null>(() => {
    if (!detail || detail.languages.length === 0) return null;
    return (
      detail.languages.find((l) => l.language_id === languageId) ??
      detail.languages[0] ??
      null
    );
  }, [detail, languageId]);

  const hasWrapperCode = useMemo(() => {
    if (!currentLang) return false;
    return (
      currentLang.pre_function_code.trim().length > 0 ||
      currentLang.post_function_code.trim().length > 0
    );
  }, [currentLang]);

  const fallbackReason = useMemo(() => {
    if (!detail) return null;
    if (detail.is_proctored_exam) {
      return 'This question belongs to a proctored exam and must be completed in the Newton portal window.';
    }
    if (detail.locked) {
      return 'This playground is currently locked by Newton School.';
    }
    if (detail.has_telemetry_token) {
      return 'This coding question requires Newton School telemetry and opens in the Newton portal popup.';
    }
    if (
      detail.question_type !== null &&
      detail.question_type !== undefined &&
      detail.question_type !== 3
    ) {
      return 'This question type is not a coding playground and opens in the Newton portal popup.';
    }
    if (detail.languages.length === 0) {
      return 'No coding languages were returned for this playground.';
    }
    return null;
  }, [detail]);

  const visibleTestCases = useMemo(
    () => (detail?.test_cases ?? []).filter((tc) => !tc.hidden),
    [detail]
  );

  const loadPlayground = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchCodingPlayground(session.access_token, target.playgroundHash);
      if (unmountedRef.current) return;
      setDetail(data);
      const initialLang =
        data.language_id ?? data.languages[0]?.language_id ?? 71;
      setLanguageId(initialLang);
      setCode(data.source_code);
      setStdin(data.standard_input);
      setScratchpad(data.scratchpad_content ?? '');
      lastSavedAtRef.current = data.last_saved_at ?? null;
      draftsByLangRef.current = { [initialLang]: data.source_code };
      lastSavedSnapshotRef.current = JSON.stringify({
        code: data.source_code,
        stdin: data.standard_input,
        languageId: initialLang,
        scratchpad: data.scratchpad_content ?? '',
      });
      setSaveState('saved');

      // Fetch submission list & latest submission in background
      const username = data.user?.username ?? '';
      fetchAllCodingSubmissions(session.access_token, data.hash)
        .then((list) => {
          if (!unmountedRef.current) setSubmissions(list);
        })
        .catch(() => {});
      if (username) {
        fetchLatestCodingSubmission(session.access_token, data.hash, username)
          .then((latest) => {
            if (!unmountedRef.current && latest.has_submission) {
              setLatestSubmission(latest);
            }
          })
          .catch(() => {});
      }
    } catch (err) {
      if (unmountedRef.current) return;
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      setLoadError(formatDisplayError(err));
    } finally {
      if (!unmountedRef.current) {
        setLoading(false);
      }
    }
  }, [session.access_token, target.playgroundHash, onSessionExpired]);

  useEffect(() => {
    loadPlayground();
  }, [loadPlayground]);

  const currentSnapshot = useMemo(
    () => JSON.stringify({ code, stdin, languageId, scratchpad }),
    [code, stdin, languageId, scratchpad]
  );

  const performSave = useCallback(
    async (silent = false) => {
      if (!detail || fallbackReason) return;
      setSaveState('saving');
      setSaveError(null);
      try {
        const res = await saveCodingPlayground(session.access_token, {
          playground_hash: detail.hash,
          source_code: code,
          standard_input: stdin,
          language_id: languageId,
          scratchpad_content: scratchpad,
          last_saved_at: lastSavedAtRef.current,
        });
        if (unmountedRef.current) return;
        if (res.last_saved_at) {
          lastSavedAtRef.current = res.last_saved_at;
        }
        lastSavedSnapshotRef.current = JSON.stringify({ code, stdin, languageId, scratchpad });
        setSaveState('saved');
      } catch (err) {
        if (unmountedRef.current) return;
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setSaveState('error');
        if (!silent) {
          setSaveError(formatDisplayError(err));
        }
      }
    },
    [detail, fallbackReason, session.access_token, code, stdin, languageId, scratchpad, onSessionExpired]
  );

  // Debounced auto-save when code / stdin / language / scratchpad changes
  useEffect(() => {
    if (!detail || fallbackReason || loading) return;
    if (currentSnapshot === lastSavedSnapshotRef.current) return;
    setSaveState('dirty');
    const timer = window.setTimeout(() => {
      if (!unmountedRef.current) {
        performSave(true);
      }
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [currentSnapshot, detail, fallbackReason, loading, performSave]);

  const handleLanguageChange = useCallback(
    (nextLangId: number) => {
      if (!detail || nextLangId === languageId) return;
      draftsByLangRef.current[languageId] = code;
      const nextLang = detail.languages.find((l) => l.language_id === nextLangId);
      const nextCode =
        draftsByLangRef.current[nextLangId] ?? nextLang?.function_code ?? '';
      setLanguageId(nextLangId);
      setCode(nextCode);
      setConfirmReset(false);
    },
    [detail, languageId, code]
  );

  const handleResetTemplate = useCallback(() => {
    if (!currentLang) return;
    draftsByLangRef.current[currentLang.language_id] = currentLang.function_code;
    setCode(currentLang.function_code);
    setConfirmReset(false);
  }, [currentLang]);

  const handleRun = useCallback(async () => {
    if (!detail || !currentLang || running || fallbackReason) return;
    setConsoleCollapsed(false);
    setRunning(true);
    setRunError(null);
    try {
      const result = await runCodeJudge0(session.access_token, {
        source_code: code,
        pre_function_code: currentLang.pre_function_code || null,
        post_function_code: currentLang.post_function_code || null,
        stdin,
        language_id: currentLang.language_id,
        cpu_time_limit: currentLang.cpu_time_limit ?? null,
        cpu_extra_time: currentLang.cpu_extra_time ?? null,
        wall_time_limit: currentLang.wall_time_limit ?? null,
        memory_limit: currentLang.memory_limit ?? null,
        stack_limit: currentLang.stack_limit ?? null,
        max_processes_and_or_threads: currentLang.max_processes_and_or_threads ?? null,
        max_file_size: currentLang.max_file_size ?? null,
        number_of_runs: currentLang.number_of_runs ?? null,
        enable_network: currentLang.enable_network ?? null,
      });
      if (unmountedRef.current) return;
      setRunResult(result);
      setConsoleTab('output');
    } catch (err) {
      if (unmountedRef.current) return;
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      setRunError(formatDisplayError(err));
      setConsoleTab('output');
    } finally {
      if (!unmountedRef.current) {
        setRunning(false);
      }
    }
  }, [detail, currentLang, running, fallbackReason, session.access_token, code, stdin, onSessionExpired]);

  const handleExpectedOutput = useCallback(async () => {
    if (!detail || loadingExpected || fallbackReason) return;
    const requestedStdin = stdin;
    setLoadingExpected(true);
    setExpectedError(null);
    setConsoleCollapsed(false);
    setConsoleTab('input');
    try {
      const res = await runExpectedOutput(session.access_token, detail.hash, requestedStdin);
      if (unmountedRef.current) return;
      expectedForStdinRef.current = requestedStdin;
      setExpectedResult(res);
    } catch (err) {
      if (unmountedRef.current) return;
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      setExpectedError(formatDisplayError(err));
    } finally {
      if (!unmountedRef.current) {
        setLoadingExpected(false);
      }
    }
  }, [detail, loadingExpected, fallbackReason, session.access_token, stdin, onSessionExpired]);

  const handleToggleExpectedSplit = useCallback(() => {
    const next = !showExpectedSplit;
    setShowExpectedSplit(next);
    if (
      next &&
      !loadingExpected &&
      (expectedForStdinRef.current !== stdin || (!expectedResult && !expectedError))
    ) {
      void handleExpectedOutput();
    }
  }, [
    showExpectedSplit,
    loadingExpected,
    stdin,
    expectedResult,
    expectedError,
    handleExpectedOutput,
  ]);

  const refreshSubmissions = useCallback(async () => {
    if (!detail) return;
    setLoadingSubmissions(true);
    try {
      const list = await fetchAllCodingSubmissions(session.access_token, detail.hash);
      if (!unmountedRef.current) {
        setSubmissions(list);
      }
    } catch (err) {
      if (isUnauthorizedError(err)) onSessionExpired();
    } finally {
      if (!unmountedRef.current) setLoadingSubmissions(false);
    }
  }, [detail, session.access_token, onSessionExpired]);

  const handleSubmit = useCallback(async () => {
    if (!detail || !currentLang || submitting || pollingSubmission || fallbackReason) return;
    const prevHash = latestSubmission?.hash ?? null;
    setConsoleCollapsed(false);
    setSubmitting(true);
    setSubmitError(null);
    setConsoleTab('tests');
    try {
      const saveRes = await submitCodingPlayground(session.access_token, {
        playground_hash: detail.hash,
        source_code: code,
        standard_input: stdin,
        language_id: currentLang.language_id,
        scratchpad_content: scratchpad,
        last_saved_at: lastSavedAtRef.current,
      });
      if (unmountedRef.current) return;
      if (saveRes.last_saved_at) {
        lastSavedAtRef.current = saveRes.last_saved_at;
      }
      lastSavedSnapshotRef.current = JSON.stringify({ code, stdin, languageId, scratchpad });
      setSaveState('saved');
      setSubmitting(false);
      setPollingSubmission(true);

      const username = detail.user?.username ?? '';
      const delays = [600, 800, 1000, 1200, 1400, 1600];
      let latest: CodingLatestSubmission | null = null;
      for (let attempt = 0; attempt < 28; attempt += 1) {
        await sleep(delays[Math.min(attempt, delays.length - 1)]);
        if (unmountedRef.current) return;
        const next = await fetchLatestCodingSubmission(
          session.access_token,
          detail.hash,
          username
        );
        if (unmountedRef.current) return;
        latest = next;
        setLatestSubmission(next);

        const isNewHash = prevHash === null || next.hash !== prevHash;
        if (next.has_submission && !next.is_pending && (isNewHash || attempt >= 5)) {
          break;
        }
      }

      if (latest && latest.has_submission && !latest.is_pending) {
        const passedAll =
          latest.current_status === 3 &&
          !latest.wrong_submission &&
          latest.total_test_cases > 0 &&
          latest.number_of_test_cases_passing >= latest.total_test_cases;
        onSubmissionUpdate?.(passedAll);
      }
      refreshSubmissions();
    } catch (err) {
      if (unmountedRef.current) return;
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      setSubmitError(formatDisplayError(err));
    } finally {
      if (!unmountedRef.current) {
        setSubmitting(false);
        setPollingSubmission(false);
      }
    }
  }, [
    detail,
    currentLang,
    submitting,
    pollingSubmission,
    fallbackReason,
    latestSubmission?.hash,
    session.access_token,
    code,
    stdin,
    languageId,
    scratchpad,
    onSubmissionUpdate,
    refreshSubmissions,
    onSessionExpired,
  ]);

  const handleSelectSubmission = useCallback(
    async (subHash: string) => {
      if (!detail) return;
      setSelectedSubHash(subHash);
      setSelectedSubDetail(null);
      setLoadingSubDetail(true);
      try {
        const res = await fetchCodingSubmissionDetail(
          session.access_token,
          detail.hash,
          subHash
        );
        if (!unmountedRef.current) {
          setSelectedSubDetail(res);
        }
      } catch (err) {
        if (isUnauthorizedError(err)) onSessionExpired();
      } finally {
        if (!unmountedRef.current) setLoadingSubDetail(false);
      }
    },
    [detail, session.access_token, onSessionExpired]
  );

  const handleUnlockHint = useCallback(
    async (hintHash: string) => {
      if (!detail || unlockingHintHash) return;
      setUnlockingHintHash(hintHash);
      setHintError(null);
      try {
        const res = await unlockCodingHint(session.access_token, detail.hash, hintHash);
        if (unmountedRef.current) return;
        const unlockedText =
          (typeof res.hint_text === 'string' && res.hint_text) ||
          (typeof res.hint === 'string' && res.hint) ||
          (typeof res.text === 'string' && res.text) ||
          (typeof res.content === 'string' && res.content) ||
          null;
        if (unlockedText) {
          setDetail((prev) =>
            prev
              ? {
                  ...prev,
                  hints: prev.hints.map((h) =>
                    h.hash === hintHash ? { ...h, text: unlockedText, unlocked: true } : h
                  ),
                }
              : prev
          );
        } else {
          const refreshed = await fetchCodingPlayground(session.access_token, detail.hash);
          if (!unmountedRef.current) setDetail(refreshed);
        }
      } catch (err) {
        if (unmountedRef.current) return;
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setHintError(formatDisplayError(err));
      } finally {
        if (!unmountedRef.current) setUnlockingHintHash(null);
      }
    },
    [detail, unlockingHintHash, session.access_token, onSessionExpired]
  );

  const loadSolution = useCallback(async () => {
    if (!detail || loadingSolution || solutionData) return;
    setLoadingSolution(true);
    setSolutionError(null);
    try {
      const res = await fetchCodingSolution(session.access_token, detail.hash);
      if (!unmountedRef.current) setSolutionData(res);
    } catch (err) {
      if (unmountedRef.current) return;
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      setSolutionError(formatDisplayError(err));
    } finally {
      if (!unmountedRef.current) setLoadingSolution(false);
    }
  }, [detail, loadingSolution, solutionData, session.access_token, onSessionExpired]);

  const handleLeftTabChange = useCallback(
    (tab: LeftTab) => {
      setLeftTab(tab);
      if (tab === 'submissions' && detail && submissions.length === 0) {
        refreshSubmissions();
      } else if (tab === 'solution' && detail?.can_view_solution) {
        loadSolution();
      }
    },
    [detail, submissions.length, refreshSubmissions, loadSolution]
  );

  const handleOpenOnNewton = useCallback(() => {
    const url = detail?.fallback_url || target.fallbackUrl;
    const hash = detail?.hash || target.playgroundHash;
    const title = detail?.question_title || target.title;
    openPlaygroundPopup(hash, url, title).catch(() => {});
  }, [detail, target]);

  const handleClose = useCallback(() => {
    if (detail && !fallbackReason && currentSnapshot !== lastSavedSnapshotRef.current) {
      saveCodingPlayground(session.access_token, {
        playground_hash: detail.hash,
        source_code: code,
        standard_input: stdin,
        language_id: languageId,
        scratchpad_content: scratchpad,
        last_saved_at: lastSavedAtRef.current,
      }).catch(() => {});
    }
    onClose();
  }, [detail, fallbackReason, currentSnapshot, session.access_token, code, stdin, languageId, scratchpad, onClose]);

  useEffect(() => {
    if (saveState === 'saved') {
      setSaveFaded(false);
      const timer = window.setTimeout(() => {
        if (!unmountedRef.current) setSaveFaded(true);
      }, 2000);
      return () => window.clearTimeout(timer);
    }
    if (saveState === 'idle') {
      setSaveFaded(true);
    } else {
      setSaveFaded(false);
    }
  }, [saveState]);

  useEffect(() => {
    if (!settingsOpen) return;
    function handleOutside(event: MouseEvent) {
      const targetEl = event.target as Node | null;
      if (settingsWrapRef.current && targetEl && !settingsWrapRef.current.contains(targetEl)) {
        setSettingsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [settingsOpen]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.altKey) {
        if (event.key === '+' || event.key === '=') {
          event.preventDefault();
          event.stopPropagation();
          setFontSize((f) => Math.min(30, f + 1));
          return;
        }
        if (event.key === '-' || event.key === '_') {
          event.preventDefault();
          event.stopPropagation();
          setFontSize((f) => Math.max(11, f - 1));
          return;
        }
      }
      if (event.key === 'Escape') {
        if (settingsOpen) {
          event.stopPropagation();
          setSettingsOpen(false);
          return;
        }
        const active = document.activeElement;
        if (active && active.closest('.cm-panel')) return;
        event.stopPropagation();
        handleClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [handleClose, settingsOpen]);

  // 1:1 pointer-captured hairline splitters
  const handleVerticalPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      const container = workspaceRef.current;
      if (!container) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const rect = container.getBoundingClientRect();
      const dividerX = rect.left + (splitPct / 100) * rect.width;
      vDragRef.current = {
        pointerId: event.pointerId,
        grabOffset: event.clientX - dividerX,
      };
      setDraggingSplit('v');
    },
    [splitPct]
  );

  const handleVerticalPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = vDragRef.current;
    const container = workspaceRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    const rawPct = ((event.clientX - drag.grabOffset - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(24, Math.min(66, rawPct)));
  }, []);

  const handleVerticalPointerEnd = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = vDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    vDragRef.current = null;
    setDraggingSplit(null);
  }, []);

  const handleHorizontalPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      const container = rightPaneRef.current;
      if (!container) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const rect = container.getBoundingClientRect();
      const visibleHeight = consoleCollapsed ? CONSOLE_HEADER_HEIGHT : consoleHeight;
      const dividerY = rect.bottom - visibleHeight;
      hDragRef.current = {
        pointerId: event.pointerId,
        grabOffset: event.clientY - dividerY,
      };
      setDraggingSplit('h');
    },
    [consoleCollapsed, consoleHeight]
  );

  const handleHorizontalPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = hDragRef.current;
    const container = rightPaneRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !container) return;
    const rect = container.getBoundingClientRect();
    const nextHeight = rect.bottom - (event.clientY - drag.grabOffset);
    if (nextHeight < CONSOLE_COLLAPSE_THRESHOLD) {
      setConsoleCollapsed(true);
      return;
    }
    const maxHeight = Math.max(CONSOLE_MIN_HEIGHT + 20, rect.height - 140);
    const clamped = Math.max(CONSOLE_MIN_HEIGHT, Math.min(maxHeight, nextHeight));
    setConsoleCollapsed(false);
    setConsoleHeight(clamped);
  }, []);

  const handleHorizontalPointerEnd = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = hDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    hDragRef.current = null;
    setDraggingSplit(null);
  }, []);

  const handleCopy = useCallback((key: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => {
        if (!unmountedRef.current) setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    }).catch(() => {});
  }, []);

  const hasErrorOutput = Boolean(
    runError ||
      runResult?.stderr?.trim() ||
      runResult?.compile_output?.trim() ||
      runResult?.message?.trim()
  );

  const outputMatchesExpected = useMemo(() => {
    if (!runResult || !expectedResult) return null;
    if (runResult.status_id !== 3 || expectedResult.status_id !== 3) return null;
    return normalizeOutput(runResult.stdout) === normalizeOutput(expectedResult.stdout);
  }, [runResult, expectedResult]);

  const solutionParts = useMemo(
    () => extractSolutionParts(solutionData ?? detail?.editorial ?? null),
    [solutionData, detail?.editorial]
  );

  const showHintsTab = (detail?.total_hints ?? 0) > 0 || (detail?.hints.length ?? 0) > 0;
  const showSolutionTab = Boolean(detail?.can_view_solution || detail?.editorial);

  const isTauri =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__);

  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    const syncFullscreen = () => {
      getCurrentWindow()
        .isFullscreen()
        .then((full) => {
          if (!cancelled) setIsFullscreen(full);
        })
        .catch(() => {});
    };
    syncFullscreen();
    window.addEventListener('resize', syncFullscreen);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', syncFullscreen);
    };
  }, [isTauri]);

  const displayTitle = detail?.question_title || target.title;
  const displaySub =
    detail?.assignment_title || target.assignmentTitle || target.courseName || 'Coding Playground';

  const problemMetaLine = useMemo(() => {
    if (!detail) return '';
    const parts: string[] = [];
    if (detail.max_achievable_points !== null && detail.max_achievable_points !== undefined) {
      parts.push(`${detail.earned_points ?? 0} / ${detail.max_achievable_points} pts`);
    } else if (detail.max_marks !== null && detail.max_marks !== undefined) {
      parts.push(`${detail.max_marks} marks`);
    }
    if (currentLang?.cpu_time_limit !== null && currentLang?.cpu_time_limit !== undefined) {
      parts.push(`${currentLang.cpu_time_limit}s`);
    }
    const mem = formatMemory(currentLang?.memory_limit);
    if (mem) {
      parts.push(mem);
    }
    if (detail.test_cases.length > 0) {
      parts.push(
        `${detail.test_cases.length} ${detail.test_cases.length === 1 ? 'test' : 'tests'}`
      );
    }
    return parts.join(' · ');
  }, [detail, currentLang]);

  const latestPassedAll =
    latestSubmission?.has_submission &&
    !latestSubmission.is_pending &&
    latestSubmission.current_status === 3 &&
    !latestSubmission.wrong_submission &&
    latestSubmission.total_test_cases > 0 &&
    latestSubmission.number_of_test_cases_passing >= latestSubmission.total_test_cases;

  return (
    <motion.div
      className="predict-overlay cp-overlay"
      data-ide-theme={ideTheme}
      style={{ '--cp-q-font-size': `${questionFontSize}px` } as CSSProperties}
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10 }}
      transition={FLUID_SPRING}
    >
      <div
        className={`predict-topbar cp-topbar${isTauri ? ' is-tauri' : ''}${isFullscreen ? ' is-fullscreen' : ''}`}
        data-tauri-drag-region
      >
        <div className="predict-topbar-left">
          <button
            type="button"
            className="predict-back-btn pressable"
            onClick={handleClose}
          >
            <ArrowLeft size={14} />
            <span>Back</span>
          </button>
          <span className="predict-topbar-divider" aria-hidden="true" />
          <span className="cp-topbar-breadcrumb" title={displaySub}>
            {displaySub}
          </span>
          {latestPassedAll && (
            <span className="cp-chip is-pass">
              <CheckCircle2 size={11} />
              <span>Accepted</span>
            </span>
          )}
        </div>

        <div className="predict-topbar-right">
          {detail && !fallbackReason && (
            <>
              <span
                className={`cp-save-status${saveFaded ? ' is-faded' : ''}${
                  saveState === 'dirty'
                    ? ' is-dirty'
                    : saveState === 'error'
                      ? ' is-error'
                      : saveState === 'saved'
                        ? ' is-saved'
                        : ''
                }`}
                title={saveError ?? undefined}
                aria-live="polite"
              >
                {saveState === 'saving' ? (
                  <>
                    <Loader2 size={11} className="spin" />
                    <span>Saving…</span>
                  </>
                ) : saveState === 'saved' ? (
                  <span>Saved</span>
                ) : saveState === 'dirty' ? (
                  <span>Unsaved</span>
                ) : saveState === 'error' ? (
                  <span>Save failed</span>
                ) : (
                  <span>Synced</span>
                )}
              </span>

              <button
                type="button"
                className="cp-icon-btn pressable"
                aria-label="Save code"
                title="Save (⌘S / Ctrl+S)"
                disabled={saveState === 'saving'}
                onClick={() => performSave(false)}
              >
                <Save size={14} />
              </button>
            </>
          )}

          <button
            type="button"
            className="cp-icon-btn pressable"
            aria-label={ideTheme === 'moonlit' ? 'Switch IDE to light mode' : 'Switch IDE to dark mode'}
            title={ideTheme === 'moonlit' ? 'Switch IDE to light mode' : 'Switch IDE to dark mode'}
            onClick={() => setIdeTheme((prev) => (prev === 'moonlit' ? 'dawn' : 'moonlit'))}
          >
            {ideTheme === 'moonlit' ? <Sun size={14} /> : <Moon size={14} />}
          </button>

          <button
            type="button"
            className="cp-icon-btn pressable"
            aria-label="Open on Newton"
            title="Open on Newton School"
            onClick={handleOpenOnNewton}
          >
            <ExternalLink size={14} />
          </button>

          <button
            type="button"
            className="cp-icon-btn pressable"
            aria-label="Reload playground"
            title="Reload playground"
            disabled={loading}
            onClick={loadPlayground}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      <div className="cp-body">
        {loading ? (
          <div className="cp-center-wrap">
            <div className="cp-loading-card">
              <Loader2 size={18} className="spin" />
              <span>Preparing coding workspace…</span>
            </div>
          </div>
        ) : loadError ? (
          <div className="cp-center-wrap">
            <div className="cp-fallback-card">
              <span className="cp-fallback-icon">
                <AlertTriangle size={20} />
              </span>
              <h2 className="cp-fallback-title">Could not load workspace</h2>
              <p className="cp-fallback-desc">{loadError}</p>
              <div className="cp-fallback-actions">
                <button
                  type="button"
                  className="cp-submit-btn pressable"
                  onClick={loadPlayground}
                >
                  <RefreshCw size={13} />
                  <span>Retry</span>
                </button>
                <button
                  type="button"
                  className="cp-run-btn pressable"
                  onClick={handleOpenOnNewton}
                >
                  <ExternalLink size={13} />
                  <span>Open on Newton</span>
                </button>
              </div>
            </div>
          </div>
        ) : fallbackReason ? (
          <div className="cp-center-wrap">
            <div className="cp-fallback-card">
              <span className="cp-fallback-icon">
                <ShieldAlert size={20} />
              </span>
              <h2 className="cp-fallback-title">Open in Newton Portal</h2>
              <p className="cp-fallback-desc">{fallbackReason}</p>
              <div className="cp-fallback-actions">
                <button
                  type="button"
                  className="cp-submit-btn pressable"
                  onClick={handleOpenOnNewton}
                >
                  <ExternalLink size={13} />
                  <span>Open on Newton</span>
                </button>
                <button
                  type="button"
                  className="cp-run-btn pressable"
                  onClick={handleClose}
                >
                  <span>Go Back</span>
                </button>
              </div>
            </div>
          </div>
        ) : detail ? (
          <div
            ref={workspaceRef}
            className={`cp-workspace${draggingSplit ? ` is-dragging-${draggingSplit}` : ''}`}
          >
            {/* Left Pane: Problem / Submissions / Hints / Solution / Scratchpad */}
            <section
              className="cp-pane cp-pane-left"
              style={{ flex: `0 0 ${splitPct}%` }}
              aria-label="Problem details"
            >
              <nav className="cp-tabs" aria-label="Problem sections">
                <button
                  type="button"
                  className={`cp-tab-btn${leftTab === 'problem' ? ' is-active' : ''}`}
                  onClick={() => handleLeftTabChange('problem')}
                >
                  <BookOpen size={13} />
                  <span>Problem</span>
                </button>
                <button
                  type="button"
                  className={`cp-tab-btn${leftTab === 'submissions' ? ' is-active' : ''}`}
                  onClick={() => handleLeftTabChange('submissions')}
                >
                  <History size={13} />
                  <span>Submissions</span>
                  {submissions.length > 0 && (
                    <span className="cp-tab-count">{submissions.length}</span>
                  )}
                </button>
                {showHintsTab && (
                  <button
                    type="button"
                    className={`cp-tab-btn${leftTab === 'hints' ? ' is-active' : ''}`}
                    onClick={() => handleLeftTabChange('hints')}
                  >
                    <Lightbulb size={13} />
                    <span>Hints</span>
                    <span className="cp-tab-count">{detail.hints.length || detail.total_hints}</span>
                  </button>
                )}
                {showSolutionTab && (
                  <button
                    type="button"
                    className={`cp-tab-btn${leftTab === 'solution' ? ' is-active' : ''}`}
                    onClick={() => handleLeftTabChange('solution')}
                  >
                    <Sparkles size={13} />
                    <span>Solution</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`cp-tab-btn${leftTab === 'notes' ? ' is-active' : ''}`}
                  onClick={() => handleLeftTabChange('notes')}
                >
                  <NotebookPen size={13} />
                  <span>Notes</span>
                </button>
              </nav>

              <div className="cp-pane-scroll">
                {leftTab === 'problem' && (
                  <>
                    <header className="cp-problem-header">
                      <h1 className="cp-problem-title">{detail.question_title}</h1>
                      {problemMetaLine && (
                        <p className="cp-problem-meta-line">{problemMetaLine}</p>
                      )}
                    </header>

                    {detail.question_thumbnail && isSafeHttpUrl(detail.question_thumbnail) && (
                      <img
                        src={detail.question_thumbnail}
                        alt={detail.question_title}
                        className="cp-problem-img"
                      />
                    )}

                    {detail.question_text && (
                      <div className="cp-section">
                        <SafeRichText html={detail.question_text} />
                      </div>
                    )}

                    {detail.input && (
                      <div className="cp-section">
                        <span className="cp-section-label">Input</span>
                        <SafeRichText html={detail.input} />
                      </div>
                    )}

                    {detail.output && (
                      <div className="cp-section">
                        <span className="cp-section-label">Output</span>
                        <SafeRichText html={detail.output} />
                      </div>
                    )}

                    {detail.constraints && (
                      <div className="cp-section">
                        <span className="cp-section-label">Constraints</span>
                        <SafeRichText html={detail.constraints} />
                      </div>
                    )}

                    {detail.example && (
                      <div className="cp-section">
                        <span className="cp-section-label">Example</span>
                        <SafeRichText html={detail.example} className="aq-example-box" />
                      </div>
                    )}

                    {visibleTestCases.length > 0 && (
                      <div className="cp-section">
                        <span className="cp-section-label">Sample Test Cases</span>
                        {visibleTestCases.map((tc, idx) => (
                          <div key={tc.hash} className="cp-sample-card">
                            <div className="cp-sample-head">
                              <span className="cp-sample-title">
                                {tc.title || `Sample ${idx + 1}`}
                              </span>
                              {tc.input !== null && tc.input !== undefined && (
                                <button
                                  type="button"
                                  className="cp-mini-btn pressable"
                                  onClick={() => {
                                    setStdin(tc.input ?? '');
                                    setConsoleTab('input');
                                  }}
                                >
                                  <Play size={10} />
                                  <span>Load Input</span>
                                </button>
                              )}
                            </div>
                            {tc.input !== null && tc.input !== undefined && (
                              <pre className="cp-io-pre">{tc.input || '(empty)'}</pre>
                            )}
                            {tc.output !== null && tc.output !== undefined && (
                              <>
                                <span className="cp-section-label">Expected</span>
                                <pre className="cp-io-pre">{tc.output || '(empty)'}</pre>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {leftTab === 'submissions' && (
                  <>
                    <div className="cp-io-head">
                      <span className="cp-section-label">Submission History</span>
                      <button
                        type="button"
                        className="cp-mini-btn pressable"
                        disabled={loadingSubmissions}
                        onClick={refreshSubmissions}
                      >
                        <RefreshCw size={11} className={loadingSubmissions ? 'spin' : ''} />
                        <span>Refresh</span>
                      </button>
                    </div>

                    {loadingSubmissions && submissions.length === 0 ? (
                      <div className="cp-empty-console">
                        <Loader2 size={14} className="spin" /> Loading submissions…
                      </div>
                    ) : submissions.length === 0 ? (
                      <div className="cp-empty-console">
                        No submissions yet. Run your code and press Submit when ready.
                      </div>
                    ) : (
                      <div className="cp-sub-list">
                        {submissions.map((sub, idx) => {
                          const tone = getStatusTone(sub.current_status);
                          const isSelected = selectedSubHash === sub.hash;
                          return (
                            <button
                              key={sub.hash}
                              type="button"
                              className={`cp-sub-row${isSelected ? ' is-selected' : ''}`}
                              onClick={() => handleSelectSubmission(sub.hash)}
                            >
                              <div className="cp-status-row">
                                <span className={`cp-chip is-${tone}`}>
                                  {sub.all_test_cases_passing ? (
                                    <CheckCircle2 size={11} />
                                  ) : (
                                    <XCircle size={11} />
                                  )}
                                  <span>{getStatusLabel(sub.current_status)}</span>
                                </span>
                                <span className="cp-tc-meta">
                                  #{submissions.length - idx}
                                </span>
                              </div>
                              <span className="cp-tc-meta">
                                {sub.number_of_test_cases_passing} passed
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {selectedSubHash && (
                      <div className="cp-sub-detail">
                        <div className="cp-io-head">
                          <span className="cp-section-label">Submission Code</span>
                          {selectedSubDetail && (
                            <button
                              type="button"
                              className="cp-mini-btn pressable"
                              onClick={() => {
                                setCode(selectedSubDetail.source_code);
                                draftsByLangRef.current[languageId] = selectedSubDetail.source_code;
                              }}
                            >
                              <Copy size={11} />
                              <span>Load into editor</span>
                            </button>
                          )}
                        </div>
                        {loadingSubDetail ? (
                          <div className="cp-empty-console">
                            <Loader2 size={14} className="spin" /> Loading details…
                          </div>
                        ) : selectedSubDetail ? (
                          <>
                            <CodeEditor
                              value={selectedSubDetail.source_code}
                              languageId={languageId}
                              theme={ideTheme}
                              readOnly
                              fontSize={12}
                              minHeight="160px"
                              ariaLabel="Submitted source code"
                            />
                            {selectedSubDetail.test_cases.length > 0 && (
                              <div className="cp-tc-grid">
                                {selectedSubDetail.test_cases.map((tc, i) => {
                                  const tone = getStatusTone(tc.status);
                                  return (
                                    <div key={tc.hash ?? i} className={`cp-tc-card is-${tone}`}>
                                      <div className="cp-tc-top">
                                        <span>{tc.title || `Case ${i + 1}`}</span>
                                        <span className={`cp-chip is-${tone}`}>
                                          {tc.status === 3 ? 'Pass' : tc.status_text}
                                        </span>
                                      </div>
                                      <span className="cp-tc-meta">
                                        {[formatTime(tc.time), formatMemory(tc.memory)]
                                          .filter(Boolean)
                                          .join(' · ') || '—'}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </>
                        ) : null}
                      </div>
                    )}
                  </>
                )}

                {leftTab === 'hints' && (
                  <>
                    {hintError && <div className="cp-inline-error">{hintError}</div>}
                    {detail.hints.length === 0 ? (
                      <div className="cp-empty-console">
                        No hint details are available for this problem.
                      </div>
                    ) : (
                      detail.hints.map((hint, idx) => (
                        <div key={hint.hash} className="cp-hint-card">
                          <div className="cp-hint-head">
                            <span className="cp-sample-title">
                              {hint.title || `Hint ${idx + 1}`}
                            </span>
                            {!hint.unlocked && (
                              <button
                                type="button"
                                className="cp-mini-btn pressable"
                                disabled={unlockingHintHash !== null}
                                onClick={() => handleUnlockHint(hint.hash)}
                              >
                                {unlockingHintHash === hint.hash ? (
                                  <Loader2 size={11} className="spin" />
                                ) : (
                                  <Lock size={11} />
                                )}
                                <span>Unlock Hint</span>
                              </button>
                            )}
                          </div>
                          {hint.text ? (
                            <SafeRichText html={hint.text} />
                          ) : (
                            <span className="cp-tc-meta">
                              Locked — click Unlock Hint to reveal.
                            </span>
                          )}
                        </div>
                      ))
                    )}
                  </>
                )}

                {leftTab === 'solution' && (
                  <>
                    {loadingSolution ? (
                      <div className="cp-empty-console">
                        <Loader2 size={14} className="spin" /> Loading solution…
                      </div>
                    ) : solutionError ? (
                      <div className="cp-inline-error">{solutionError}</div>
                    ) : !solutionParts.code && !solutionParts.editorialHtml ? (
                      <div className="cp-empty-console">
                        Solution is not unlocked for this question yet.
                      </div>
                    ) : (
                      <>
                        {solutionParts.editorialHtml && (
                          <div className="cp-section">
                            <span className="cp-section-label">Editorial</span>
                            <SafeRichText html={solutionParts.editorialHtml} />
                          </div>
                        )}
                        {solutionParts.code && (
                          <div className="cp-section">
                            <div className="cp-io-head">
                              <span className="cp-section-label">
                                Reference Solution
                                {solutionParts.languageText ? ` · ${solutionParts.languageText}` : ''}
                              </span>
                              <button
                                type="button"
                                className="cp-mini-btn pressable"
                                onClick={() => handleCopy('sol', solutionParts.code!)}
                              >
                                {copiedKey === 'sol' ? (
                                  <Check size={11} />
                                ) : (
                                  <ClipboardCopy size={11} />
                                )}
                                <span>{copiedKey === 'sol' ? 'Copied' : 'Copy'}</span>
                              </button>
                            </div>
                            <CodeEditor
                              value={solutionParts.code}
                              languageId={languageId}
                              theme={ideTheme}
                              readOnly
                              fontSize={12.5}
                              minHeight="200px"
                              ariaLabel="Reference solution code"
                            />
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}

                {leftTab === 'notes' && (
                  <div className="cp-section" style={{ flex: 1, minHeight: 0 }}>
                    <div className="cp-io-head">
                      <span className="cp-section-label">Scratchpad</span>
                      <span className="cp-tc-meta">Auto-saved with your code</span>
                    </div>
                    <textarea
                      className="cp-scratchpad"
                      value={scratchpad}
                      placeholder="Jot down edge cases, complexity notes, or test ideas…"
                      onChange={(e) => setScratchpad(e.target.value)}
                    />
                  </div>
                )}
              </div>
            </section>

            {/* Vertical Hairline Splitter */}
            <div
              className={`cp-splitter-v${draggingSplit === 'v' ? ' is-dragging' : ''}`}
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize problem and editor panes"
              aria-valuenow={Math.round(splitPct)}
              aria-valuemin={24}
              aria-valuemax={66}
              title="Drag to resize · double-click to reset"
              onPointerDown={handleVerticalPointerDown}
              onPointerMove={handleVerticalPointerMove}
              onPointerUp={handleVerticalPointerEnd}
              onPointerCancel={handleVerticalPointerEnd}
              onDoubleClick={() => setSplitPct(42)}
            />

            {/* Right Pane: Code Editor + Bottom Console */}
            <div ref={rightPaneRef} className="cp-pane-right">
              <section className="cp-pane" style={{ flex: 1 }} aria-label="Code editor pane">
                <div className="cp-editor-toolbar">
                  <div className="cp-toolbar-group">
                    <Code2 size={14} className="cp-tc-meta" />
                    <select
                      className="cp-lang-select"
                      aria-label="Programming language"
                      value={languageId}
                      onChange={(e) => handleLanguageChange(Number(e.target.value))}
                    >
                      {detail.languages.map((lang) => (
                        <option key={lang.language_id} value={lang.language_id}>
                          {lang.language_text}
                        </option>
                      ))}
                    </select>

                    {isAdmin && hasWrapperCode && (
                      <button
                        type="button"
                        className={`cp-tool-btn pressable${showWrapperCode ? ' is-active' : ''}`}
                        title="Show locked driver / assertion code"
                        onClick={() => setShowWrapperCode((prev) => !prev)}
                      >
                        <Lock size={11} />
                        <span>Wrapper</span>
                      </button>
                    )}
                  </div>

                  <div className="cp-toolbar-group">
                    <div ref={settingsWrapRef} className="cp-settings-anchor">
                      <button
                        type="button"
                        className={`cp-tool-btn pressable${settingsOpen ? ' is-active' : ''}`}
                        aria-label="Editor settings"
                        aria-haspopup="dialog"
                        aria-expanded={settingsOpen}
                        title="Editor settings"
                        onClick={() => setSettingsOpen((prev) => !prev)}
                      >
                        <SlidersHorizontal size={12} />
                      </button>

                      <AnimatePresence>
                        {settingsOpen && (
                          <motion.div
                            role="dialog"
                            aria-label="Editor settings"
                            className="cp-settings-popover"
                            initial={{ opacity: 0, y: -6, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -6, scale: 0.96 }}
                            transition={TACTILE_SPRING}
                          >
                            <div className="cp-settings-row">
                              <div className="cp-settings-label-col">
                                <span className="cp-settings-label">Editor text</span>
                                <span className="cp-settings-hint">⌘− / ⌘+</span>
                              </div>
                              <div className="cp-font-stepper" aria-label="Editor font size">
                                <button
                                  type="button"
                                  aria-label="Decrease editor font size"
                                  disabled={fontSize <= 11}
                                  onClick={() => setFontSize((f) => Math.max(11, f - 1))}
                                >
                                  −
                                </button>
                                <span>{fontSize}px</span>
                                <button
                                  type="button"
                                  aria-label="Increase editor font size"
                                  disabled={fontSize >= 30}
                                  onClick={() => setFontSize((f) => Math.min(30, f + 1))}
                                >
                                  +
                                </button>
                              </div>
                            </div>

                            <div className="cp-settings-row">
                              <span className="cp-settings-label">Question text</span>
                              <div className="cp-font-stepper" aria-label="Question text size">
                                <button
                                  type="button"
                                  aria-label="Decrease question text size"
                                  disabled={questionFontSize <= 13}
                                  onClick={() => setQuestionFontSize((f) => Math.max(13, f - 1))}
                                >
                                  −
                                </button>
                                <span>{questionFontSize}px</span>
                                <button
                                  type="button"
                                  aria-label="Increase question text size"
                                  disabled={questionFontSize >= 28}
                                  onClick={() => setQuestionFontSize((f) => Math.min(28, f + 1))}
                                >
                                  +
                                </button>
                              </div>
                            </div>

                            <div className="cp-settings-row">
                              <span className="cp-settings-label">Indent</span>
                              <div className="cp-settings-seg" role="group" aria-label="Tab width">
                                <button
                                  type="button"
                                  className={`cp-settings-seg-btn${tabSize === 2 ? ' is-active' : ''}`}
                                  aria-pressed={tabSize === 2}
                                  onClick={() => setTabSize(2)}
                                >
                                  2 sp
                                </button>
                                <button
                                  type="button"
                                  className={`cp-settings-seg-btn${tabSize === 4 ? ' is-active' : ''}`}
                                  aria-pressed={tabSize === 4}
                                  onClick={() => setTabSize(4)}
                                >
                                  4 sp
                                </button>
                              </div>
                            </div>

                            <div className="cp-settings-row">
                              <span className="cp-settings-label">Word wrap</span>
                              <button
                                type="button"
                                className={`cp-tool-btn pressable${wordWrap ? ' is-active' : ''}`}
                                aria-pressed={wordWrap}
                                onClick={() => setWordWrap((w) => !w)}
                              >
                                <WrapText size={12} />
                                <span>{wordWrap ? 'On' : 'Off'}</span>
                              </button>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    <AnimatePresence initial={false} mode="wait">
                      {confirmReset ? (
                        <motion.span
                          key="confirm"
                          className="cp-reset-popover"
                          initial={{ opacity: 0, scale: 0.94 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.94 }}
                          transition={TACTILE_SPRING}
                        >
                          <span>Reset?</span>
                          <button
                            type="button"
                            className="cp-mini-btn"
                            onClick={handleResetTemplate}
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            className="cp-mini-btn"
                            onClick={() => setConfirmReset(false)}
                          >
                            No
                          </button>
                        </motion.span>
                      ) : (
                        <button
                          key="reset"
                          type="button"
                          className="cp-tool-btn pressable"
                          title="Reset to starter template"
                          onClick={() => setConfirmReset(true)}
                        >
                          <RotateCcw size={12} />
                        </button>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                <div className="cp-editor-stack">
                  {isAdmin && showWrapperCode && currentLang?.pre_function_code.trim() && (
                    <div className="cp-wrapper-block">
                      <span className="cp-wrapper-label">
                        <Lock size={9} />
                        <span>Locked Pre-Code</span>
                      </span>
                      <pre className="cp-wrapper-pre">{currentLang.pre_function_code}</pre>
                    </div>
                  )}

                  <CodeEditor
                    value={code}
                    languageId={languageId}
                    theme={ideTheme}
                    fontSize={fontSize}
                    tabSize={tabSize}
                    wordWrap={wordWrap}
                    ariaLabel="Solution code editor"
                    onChange={(next) => {
                      setCode(next);
                      draftsByLangRef.current[languageId] = next;
                    }}
                    onRun={handleRun}
                    onSubmit={handleSubmit}
                    onSave={() => performSave(false)}
                  />

                  {isAdmin && showWrapperCode && currentLang?.post_function_code.trim() && (
                    <div className="cp-wrapper-block is-post">
                      <span className="cp-wrapper-label">
                        <Lock size={9} />
                        <span>Locked Post-Code</span>
                      </span>
                      <pre className="cp-wrapper-pre">{currentLang.post_function_code}</pre>
                    </div>
                  )}
                </div>
              </section>

              {/* Horizontal Hairline Splitter */}
              <div
                className={`cp-splitter-h${draggingSplit === 'h' ? ' is-dragging' : ''}`}
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize editor and console panes"
                aria-valuenow={consoleCollapsed ? 0 : Math.round(consoleHeight)}
                title="Drag to resize console · double-click to reset"
                onPointerDown={handleHorizontalPointerDown}
                onPointerMove={handleHorizontalPointerMove}
                onPointerUp={handleHorizontalPointerEnd}
                onPointerCancel={handleHorizontalPointerEnd}
                onDoubleClick={() => {
                  setConsoleCollapsed(false);
                  setConsoleHeight(CONSOLE_DEFAULT_HEIGHT);
                }}
              />

              {/* Bottom Collapsible Console */}
              <motion.section
                className={`cp-pane cp-console-pane${consoleCollapsed ? ' is-collapsed' : ''}`}
                initial={false}
                animate={{
                  height: consoleCollapsed ? CONSOLE_HEADER_HEIGHT : consoleHeight,
                }}
                transition={draggingSplit === 'h' ? { duration: 0 } : CONSOLE_SPRING}
                aria-label="Console and test results"
              >
                <div className="cp-console-head">
                  <div className="cp-console-tabs">
                    <button
                      type="button"
                      className={`cp-tab-btn${!consoleCollapsed && consoleTab === 'input' ? ' is-active' : ''}`}
                      onClick={() => {
                        setConsoleTab('input');
                        setConsoleCollapsed(false);
                      }}
                    >
                      <Terminal size={12} />
                      <span>Input</span>
                    </button>
                    <button
                      type="button"
                      className={`cp-tab-btn${!consoleCollapsed && consoleTab === 'output' ? ' is-active' : ''}`}
                      onClick={() => {
                        setConsoleTab('output');
                        setConsoleCollapsed(false);
                      }}
                    >
                      <span>Output</span>
                      {hasErrorOutput ? (
                        <span className="cp-tab-dot" />
                      ) : (
                        runResult?.status_id === 3 && <span className="cp-tab-dot is-ok" />
                      )}
                    </button>
                    <button
                      type="button"
                      className={`cp-tab-btn${!consoleCollapsed && consoleTab === 'tests' ? ' is-active' : ''}`}
                      onClick={() => {
                        setConsoleTab('tests');
                        setConsoleCollapsed(false);
                      }}
                    >
                      <span>Test Cases</span>
                      {latestSubmission?.has_submission && (
                        <span className="cp-tab-count">
                          {latestSubmission.number_of_test_cases_passing}/
                          {latestSubmission.total_test_cases}
                        </span>
                      )}
                    </button>
                  </div>

                  <div className="cp-console-actions">
                    <button
                      type="button"
                      className="cp-run-btn pressable"
                      disabled={running || submitting}
                      title="Run with custom input (⌘↵ / Ctrl+↵)"
                      onClick={handleRun}
                    >
                      {running ? (
                        <>
                          <Loader2 size={12} className="spin" />
                          <span>Running…</span>
                        </>
                      ) : (
                        <>
                          <Play size={12} />
                          <span>Run</span>
                          <span className="cp-kbd">⌘↵</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="cp-submit-btn pressable"
                      disabled={submitting || pollingSubmission}
                      title="Submit against hidden test cases (⌘⇧↵ / Ctrl+⇧↵)"
                      onClick={handleSubmit}
                    >
                      {submitting || pollingSubmission ? (
                        <>
                          <Loader2 size={12} className="spin" />
                          <span>{submitting ? 'Submitting…' : 'Judging…'}</span>
                        </>
                      ) : (
                        <>
                          <Send size={12} />
                          <span>Submit</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="cp-console-toggle pressable"
                      aria-label={consoleCollapsed ? 'Expand console' : 'Collapse console'}
                      aria-expanded={!consoleCollapsed}
                      title={consoleCollapsed ? 'Expand console' : 'Collapse console'}
                      onClick={() => setConsoleCollapsed((prev) => !prev)}
                    >
                      {consoleCollapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>
                  </div>
                </div>

                <div className="cp-console-body">
                  {saveError && (
                    <div className="cp-inline-error">
                      <span>{saveError}</span>
                      <button
                        type="button"
                        className="cp-mini-btn"
                        onClick={() => setSaveError(null)}
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {consoleTab === 'input' && (
                    <div
                      className={`cp-stdin-grid${showExpectedSplit ? ' has-expected' : ''}`}
                    >
                      <div className="cp-io-col">
                        <div className="cp-io-head">
                          <span className="cp-section-label">Standard Input (stdin)</span>
                          <div className="cp-toolbar-group">
                            {visibleTestCases[0]?.input && (
                              <button
                                type="button"
                                className="cp-mini-btn pressable"
                                onClick={() => setStdin(visibleTestCases[0].input ?? '')}
                              >
                                Use Sample
                              </button>
                            )}
                            <button
                              type="button"
                              role="switch"
                              aria-checked={showExpectedSplit}
                              className={`cp-expected-toggle${showExpectedSplit ? ' is-on' : ''}`}
                              onClick={handleToggleExpectedSplit}
                            >
                              <span className="cp-expected-switch" aria-hidden="true">
                                <span className="cp-expected-thumb" />
                              </span>
                              <span>Expected Output</span>
                            </button>
                          </div>
                        </div>
                        <textarea
                          className="cp-textarea"
                          value={stdin}
                          spellCheck={false}
                          placeholder="Enter custom input here…"
                          onChange={(e) => setStdin(e.target.value)}
                        />
                      </div>

                      {showExpectedSplit && (
                        <div className="cp-io-col">
                          <div className="cp-io-head">
                            <span className="cp-section-label">Expected Output</span>
                            <div className="cp-toolbar-group">
                              {expectedResult && !loadingExpected && (
                                <span
                                  className={`cp-meta-quiet is-${getStatusTone(expectedResult.status_id)}`}
                                >
                                  {formatTime(expectedResult.time) || expectedResult.status_description}
                                </span>
                              )}
                              <button
                                type="button"
                                className="cp-mini-btn pressable"
                                disabled={loadingExpected}
                                title="Compute expected output for current stdin"
                                onClick={handleExpectedOutput}
                              >
                                {loadingExpected ? (
                                  <Loader2 size={10} className="spin" />
                                ) : (
                                  <RefreshCw size={10} />
                                )}
                                <span>{loadingExpected ? 'Running…' : 'Refresh'}</span>
                              </button>
                            </div>
                          </div>
                          {loadingExpected && !expectedResult && !expectedError ? (
                            <div className="cp-expected-placeholder">
                              <Loader2 size={13} className="spin" />
                              <span>Computing expected output…</span>
                            </div>
                          ) : expectedError ? (
                            <div className="cp-inline-error">{expectedError}</div>
                          ) : expectedResult?.stderr || expectedResult?.compile_output ? (
                            <pre className="cp-io-pre is-danger" style={{ flex: 1, maxHeight: 'none' }}>
                              {expectedResult.compile_output || expectedResult.stderr}
                            </pre>
                          ) : expectedResult ? (
                            <pre className="cp-io-pre" style={{ flex: 1, maxHeight: 'none' }}>
                              {expectedResult.stdout || '(empty output)'}
                            </pre>
                          ) : (
                            <div className="cp-expected-placeholder">
                              Click Refresh to generate expected output.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {consoleTab === 'output' && (
                    <>
                      {!runResult && !hasErrorOutput ? (
                        <div className="cp-empty-console">
                          Run your code to see output here.
                        </div>
                      ) : (
                        <>
                          {runResult && (
                            <div className="cp-status-row">
                              <span className={`cp-chip is-${getStatusTone(runResult.status_id)}`}>
                                {getStatusLabel(runResult.status_id, runResult.status_description)}
                              </span>
                              {formatTime(runResult.time) && (
                                <span className="cp-chip">{formatTime(runResult.time)}</span>
                              )}
                              {formatMemory(runResult.memory) && (
                                <span className="cp-chip">{formatMemory(runResult.memory)}</span>
                              )}
                              {outputMatchesExpected !== null && (
                                <span
                                  className={`cp-chip is-${outputMatchesExpected ? 'pass' : 'fail'}`}
                                >
                                  {outputMatchesExpected ? (
                                    <CheckCircle2 size={11} />
                                  ) : (
                                    <XCircle size={11} />
                                  )}
                                  <span>
                                    {outputMatchesExpected
                                      ? 'Matches expected'
                                      : 'Differs from expected'}
                                  </span>
                                </span>
                              )}
                            </div>
                          )}

                          {runResult && (runResult.stdout || !hasErrorOutput) && (
                            <div
                              className={`cp-stdin-grid${expectedResult?.stdout !== undefined && expectedResult?.stdout !== null ? ' has-expected' : ''}`}
                            >
                              <div className="cp-io-col">
                                <span className="cp-section-label">Your Output</span>
                                <pre className="cp-io-pre" style={{ flex: 1, maxHeight: 'none' }}>
                                  {runResult.stdout || '(no stdout)'}
                                </pre>
                              </div>
                              {expectedResult?.stdout !== undefined &&
                                expectedResult?.stdout !== null && (
                                  <div className="cp-io-col">
                                    <span className="cp-section-label">Expected Output</span>
                                    <pre className="cp-io-pre" style={{ flex: 1, maxHeight: 'none' }}>
                                      {expectedResult.stdout || '(empty)'}
                                    </pre>
                                  </div>
                                )}
                            </div>
                          )}

                          {hasErrorOutput && (
                            <div className="cp-section">
                              {runError && <div className="cp-inline-error">{runError}</div>}
                              {runResult?.compile_output?.trim() && (
                                <>
                                  <span className="cp-section-label cp-danger-label">
                                    Compiler Output
                                  </span>
                                  <pre className="cp-io-pre is-danger">
                                    {runResult.compile_output}
                                  </pre>
                                </>
                              )}
                              {runResult?.stderr?.trim() && (
                                <>
                                  <span className="cp-section-label cp-danger-label">
                                    Standard Error
                                  </span>
                                  <pre className="cp-io-pre is-danger">{runResult.stderr}</pre>
                                </>
                              )}
                              {runResult?.message?.trim() && (
                                <>
                                  <span className="cp-section-label cp-danger-label">
                                    Runner Message
                                  </span>
                                  <pre className="cp-io-pre is-danger">{runResult.message}</pre>
                                </>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}

                  {consoleTab === 'tests' && (
                    <>
                      {submitError && <div className="cp-inline-error">{submitError}</div>}
                      {submitting || pollingSubmission ? (
                        <div className="cp-verdict-card">
                          <div className="cp-verdict-top">
                            <span className="cp-verdict-title">
                              <Loader2 size={14} className="spin" />
                              <span>
                                {submitting
                                  ? 'Submitting solution to Newton School…'
                                  : 'Evaluating hidden test cases…'}
                              </span>
                            </span>
                          </div>
                        </div>
                      ) : !latestSubmission || !latestSubmission.has_submission ? (
                        <div className="cp-empty-console">
                          Press Submit to evaluate your solution against hidden test cases.
                        </div>
                      ) : (
                        <>
                          <div
                            className={`cp-verdict-card is-${
                              latestSubmission.current_status === 3 &&
                              !latestSubmission.wrong_submission
                                ? 'pass'
                                : 'fail'
                            }`}
                          >
                            <div className="cp-verdict-top">
                              <span className="cp-verdict-title">
                                {latestSubmission.current_status === 3 &&
                                !latestSubmission.wrong_submission ? (
                                  <CheckCircle2 size={15} />
                                ) : (
                                  <XCircle size={15} />
                                )}
                                <span>
                                  {getStatusLabel(latestSubmission.current_status)}
                                </span>
                              </span>
                              <div className="cp-status-row">
                                <span className="cp-chip">
                                  {latestSubmission.number_of_test_cases_passing} /{' '}
                                  {latestSubmission.total_test_cases} passed
                                </span>
                                {latestSubmission.submission_score !== null &&
                                  latestSubmission.submission_score !== undefined && (
                                    <span className="cp-chip">
                                      Score {latestSubmission.submission_score}
                                    </span>
                                  )}
                              </div>
                            </div>
                          </div>

                          <div className="cp-tc-grid">
                            {latestSubmission.test_cases.map((tc, i) => {
                              const tone = getStatusTone(tc.status);
                              return (
                                <div key={tc.hash ?? i} className={`cp-tc-card is-${tone}`}>
                                  <div className="cp-tc-top">
                                    <span>
                                      {tc.title || `Test Case ${i + 1}`}
                                      {tc.hidden ? '' : ' · Sample'}
                                    </span>
                                    <span className={`cp-chip is-${tone}`}>
                                      {tc.status === 3 ? 'Pass' : tc.status_text}
                                    </span>
                                  </div>
                                  <span className="cp-tc-meta">
                                    {[formatTime(tc.time), formatMemory(tc.memory)]
                                      .filter(Boolean)
                                      .join(' · ') || '—'}
                                  </span>
                                  {!tc.hidden && tc.input && (
                                    <pre className="cp-io-pre">{tc.input}</pre>
                                  )}
                                  {!tc.hidden && tc.output && (
                                    <pre className="cp-io-pre">{tc.output}</pre>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>
              </motion.section>
            </div>
          </div>
        ) : null}
      </div>
    </motion.div>
  );
}
