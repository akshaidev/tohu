import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eraser,
  ExternalLink,
  Flag,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import { ErrorBanner } from './ErrorBanner';
import { SafeRichText, isSafeHttpUrl } from './SafeRichText';
import {
  fetchAssessmentDetails,
  openQuizWindow,
  saveAssessmentAnswer,
  submitAssessment,
  toggleAssessmentReview,
  type AssessmentDetailQuestion,
  type AssessmentDetailResponse,
} from '../services/bridge';
import { formatDisplayError, isUnauthorizedError } from '../services/errors';
import type { AuthSession } from '../services/session';

export interface SelectedQuizTarget {
  courseHash: string;
  assessmentHash: string;
  title: string;
  courseName?: string;
  backLabel?: string;
}

interface QuizOverlayProps {
  session: AuthSession;
  target: SelectedQuizTarget;
  onClose: () => void;
  onSubmitted?: (result: AssessmentDetailResponse) => void;
  onSessionExpired: () => void;
}

function getStructuredAnswerMap(q: AssessmentDetailQuestion): Record<string, string> {
  if (!q.input_answer || typeof q.input_answer !== 'object' || Array.isArray(q.input_answer)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(q.input_answer)) {
    if (v !== null && v !== undefined && String(v) !== '') {
      out[k] = String(v);
    }
  }
  return out;
}

function getResolvedMatchColumns(q: AssessmentDetailQuestion): {
  leftItems: Array<{ identifier: string; text: string }>;
  rightItems: Array<{ text: string }>;
} {
  const servedLeft = q.match_the_columns?.left_items ?? [];
  const servedRight = q.match_the_columns?.right_items ?? [];
  if (servedLeft.length > 0 && servedRight.length > 0) {
    return { leftItems: servedLeft, rightItems: servedRight };
  }
  const mappings = q.key_value_correct_answer_mappings ?? [];
  if (mappings.length > 0) {
    const uniqueRight = Array.from(
      new Set(
        mappings
          .map((m) => m.correct_answer ?? '')
          .filter((v) => v.length > 0)
      )
    ).sort();
    return {
      leftItems: mappings.map((m) => ({
        identifier: m.name,
        text: m.display_text || m.name,
      })),
      rightItems: uniqueRight.map((text) => ({ text })),
    };
  }
  return { leftItems: [], rightItems: [] };
}

function isQuestionAnswered(q: AssessmentDetailQuestion): boolean {
  if (q.question_type === 1) {
    return q.marked_choice !== null && q.marked_choice !== undefined;
  }
  if (q.question_type === 2) {
    const raw = q.input_puzzle_answer ?? (typeof q.input_answer === 'string' ? q.input_answer : '');
    return Boolean(raw.trim());
  }
  if (q.question_type === 3 || q.question_type === 4) {
    return Object.values(getStructuredAnswerMap(q)).some((v) => v.trim().length > 0);
  }
  return false;
}

function getQuestionReviewResult(q: AssessmentDetailQuestion): {
  hasKey: boolean;
  answered: boolean;
  isCorrect: boolean;
  isWrong: boolean;
  correctCount?: number;
  totalKeyCount?: number;
} {
  const answered = isQuestionAnswered(q);
  if (q.question_type === 1) {
    const hasKey = q.correct_choice !== null && q.correct_choice !== undefined;
    const isCorrect = hasKey && q.marked_choice === q.correct_choice;
    const isWrong = hasKey && answered && !isCorrect;
    return { hasKey, answered, isCorrect, isWrong };
  }
  if (q.question_type === 2) {
    const expected = q.correct_answer?.trim() ?? '';
    const hasKey = expected.length > 0;
    const raw = q.input_puzzle_answer ?? (typeof q.input_answer === 'string' ? q.input_answer : '');
    const actual = raw.trim();
    const isCorrect = hasKey && answered && actual === expected;
    const isWrong = hasKey && answered && !isCorrect;
    return { hasKey, answered, isCorrect, isWrong };
  }
  if (q.question_type === 3 || q.question_type === 4) {
    const mappings = q.key_value_correct_answer_mappings ?? [];
    if (mappings.length === 0) {
      return { hasKey: false, answered, isCorrect: false, isWrong: false };
    }
    const userMap = getStructuredAnswerMap(q);
    let correctCount = 0;
    for (const m of mappings) {
      const actual = (userMap[m.name] ?? '').trim();
      const expected = (m.correct_answer ?? '').trim();
      if (actual.length > 0 && actual === expected) {
        correctCount += 1;
      }
    }
    const isCorrect = correctCount === mappings.length;
    const isWrong = answered && !isCorrect;
    return {
      hasKey: true,
      answered,
      isCorrect,
      isWrong,
      correctCount,
      totalKeyCount: mappings.length,
    };
  }
  return { hasKey: false, answered, isCorrect: false, isWrong: false };
}

function formatNumber(val?: number | null): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '0';
  return Number.isInteger(val) ? String(val) : val.toFixed(1).replace(/\.0$/, '');
}

function formatDuration(raw?: number | string | null): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  const totalSec = num > 100000 ? Math.floor(num / 1000) : Math.floor(num);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m left`;
  if (m > 0) return `${m}m left`;
  return `${totalSec}s left`;
}

export function QuizOverlay({
  session,
  target,
  onClose,
  onSubmitted,
  onSessionExpired,
}: QuizOverlayProps) {
  const [details, setDetails] = useState<AssessmentDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [savingQuestionHash, setSavingQuestionHash] = useState<string | null>(null);
  const [savingChoiceIndex, setSavingChoiceIndex] = useState<number | null>(null);
  const [clearingHash, setClearingHash] = useState<string | null>(null);
  const [reviewingHash, setReviewingHash] = useState<string | null>(null);
  const [puzzleDraft, setPuzzleDraft] = useState('');
  const [blanksDraft, setBlanksDraft] = useState<Record<string, string>>({});

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadingRef = useRef(false);
  const lastMarkedAtRef = useRef(0);

  const nextClientMarkedAt = useCallback(() => {
    const next = Math.max(Date.now(), lastMarkedAtRef.current + 1);
    lastMarkedAtRef.current = next;
    return next;
  }, []);

  const loadDetails = useCallback(
    async (silent = false) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const data = await fetchAssessmentDetails(
          session.access_token,
          target.courseHash,
          target.assessmentHash
        );
        setDetails(data);
        setError(null);
        setCurrentIndex((prev) =>
          data.questions.length > 0 ? Math.min(prev, data.questions.length - 1) : 0
        );
      } catch (err) {
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        if (!silent) {
          setError(formatDisplayError(err));
        }
      } finally {
        loadingRef.current = false;
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [session.access_token, target.courseHash, target.assessmentHash, onSessionExpired]
  );

  useEffect(() => {
    setDetails(null);
    setCurrentIndex(0);
    setActionError(null);
    setConfirmOpen(false);
    loadDetails(false);
  }, [loadDetails]);

  const questions = details?.questions ?? [];
  const currentQuestion = questions[currentIndex] ?? null;
  const completed = Boolean(details?.completed);
  const totalQuestions = questions.length;

  useEffect(() => {
    if (!currentQuestion) {
      setPuzzleDraft('');
      setBlanksDraft({});
      return;
    }
    if (currentQuestion.question_type === 2) {
      const raw =
        currentQuestion.input_puzzle_answer ??
        (typeof currentQuestion.input_answer === 'string' ? currentQuestion.input_answer : '');
      setPuzzleDraft(raw);
      setBlanksDraft({});
    } else if (currentQuestion.question_type === 3) {
      setBlanksDraft(getStructuredAnswerMap(currentQuestion));
      setPuzzleDraft('');
    } else {
      setPuzzleDraft('');
      setBlanksDraft({});
    }
  }, [currentQuestion?.hash, currentQuestion?.question_type, currentQuestion?.input_puzzle_answer, currentQuestion?.input_answer]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (confirmOpen) {
          if (!submitting) setConfirmOpen(false);
        } else {
          onClose();
        }
        return;
      }

      if (confirmOpen) return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (event.key === 'ArrowLeft') {
        setCurrentIndex((prev) => Math.max(0, prev - 1));
      } else if (event.key === 'ArrowRight') {
        setCurrentIndex((prev) => (totalQuestions > 0 ? Math.min(totalQuestions - 1, prev + 1) : 0));
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [confirmOpen, submitting, onClose, totalQuestions]);

  const stats = useMemo(() => {
    let answered = 0;
    let flagged = 0;
    let correct = 0;
    let hasAnswerKey = false;
    for (const q of questions) {
      const review = getQuestionReviewResult(q);
      if (review.answered) answered += 1;
      if (q.marked_for_review) flagged += 1;
      if (review.hasKey) {
        hasAnswerKey = true;
        if (review.isCorrect) correct += 1;
      }
    }
    return {
      answered,
      unanswered: Math.max(0, questions.length - answered),
      flagged,
      correct,
      hasAnswerKey,
    };
  }, [questions]);

  const handleSelectChoice = useCallback(
    async (question: AssessmentDetailQuestion, value: string, index: number) => {
      if (completed || savingQuestionHash || clearingHash) return;
      setActionError(null);
      const isClearing = question.marked_choice === index;
      const nextValue = isClearing ? '' : value;
      const nextIndex = isClearing ? null : index;

      setSavingQuestionHash(question.hash);
      setSavingChoiceIndex(index);
      try {
        await saveAssessmentAnswer(
          session.access_token,
          target.courseHash,
          target.assessmentHash,
          question.hash,
          nextValue,
          nextClientMarkedAt()
        );
        setDetails((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            questions: prev.questions.map((q) =>
              q.hash === question.hash ? { ...q, marked_choice: nextIndex } : q
            ),
          };
        });
      } catch (err) {
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setActionError(formatDisplayError(err));
      } finally {
        setSavingQuestionHash(null);
        setSavingChoiceIndex(null);
      }
    },
    [
      completed,
      savingQuestionHash,
      clearingHash,
      session.access_token,
      target.courseHash,
      target.assessmentHash,
      nextClientMarkedAt,
      onSessionExpired,
    ]
  );

  const handleSavePuzzleAnswer = useCallback(
    async (question: AssessmentDetailQuestion, value: string) => {
      if (completed || savingQuestionHash || clearingHash) return;
      setActionError(null);
      const trimmed = value.trim();
      setSavingQuestionHash(question.hash);
      try {
        await saveAssessmentAnswer(
          session.access_token,
          target.courseHash,
          target.assessmentHash,
          question.hash,
          trimmed,
          nextClientMarkedAt()
        );
        setDetails((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            questions: prev.questions.map((q) =>
              q.hash === question.hash
                ? { ...q, input_puzzle_answer: trimmed || null, input_answer: trimmed || null }
                : q
            ),
          };
        });
      } catch (err) {
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setActionError(formatDisplayError(err));
      } finally {
        setSavingQuestionHash(null);
      }
    },
    [
      completed,
      savingQuestionHash,
      clearingHash,
      session.access_token,
      target.courseHash,
      target.assessmentHash,
      nextClientMarkedAt,
      onSessionExpired,
    ]
  );

  const handleSaveStructuredAnswer = useCallback(
    async (question: AssessmentDetailQuestion, nextMap: Record<string, string>) => {
      if (completed || savingQuestionHash || clearingHash) return;
      setActionError(null);
      const cleaned: Record<string, string> = {};
      for (const [k, v] of Object.entries(nextMap)) {
        const val = question.question_type === 3 ? v.trim() : v;
        if (val !== '') {
          cleaned[k] = val;
        }
      }
      setSavingQuestionHash(question.hash);
      try {
        await saveAssessmentAnswer(
          session.access_token,
          target.courseHash,
          target.assessmentHash,
          question.hash,
          cleaned,
          nextClientMarkedAt()
        );
        setDetails((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            questions: prev.questions.map((q) =>
              q.hash === question.hash
                ? { ...q, input_answer: Object.keys(cleaned).length > 0 ? cleaned : null }
                : q
            ),
          };
        });
      } catch (err) {
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setActionError(formatDisplayError(err));
      } finally {
        setSavingQuestionHash(null);
      }
    },
    [
      completed,
      savingQuestionHash,
      clearingHash,
      session.access_token,
      target.courseHash,
      target.assessmentHash,
      nextClientMarkedAt,
      onSessionExpired,
    ]
  );

  const handleClearSelection = useCallback(
    async (question: AssessmentDetailQuestion) => {
      if (completed || savingQuestionHash || clearingHash) return;
      setActionError(null);
      setClearingHash(question.hash);
      const isStructured = question.question_type === 3 || question.question_type === 4;
      try {
        await saveAssessmentAnswer(
          session.access_token,
          target.courseHash,
          target.assessmentHash,
          question.hash,
          isStructured ? {} : '',
          nextClientMarkedAt()
        );
        setDetails((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            questions: prev.questions.map((q) =>
              q.hash === question.hash
                ? {
                    ...q,
                    marked_choice: null,
                    input_answer: null,
                    input_puzzle_answer: null,
                  }
                : q
            ),
          };
        });
        setPuzzleDraft('');
        setBlanksDraft({});
      } catch (err) {
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setActionError(formatDisplayError(err));
      } finally {
        setClearingHash(null);
      }
    },
    [
      completed,
      savingQuestionHash,
      clearingHash,
      session.access_token,
      target.courseHash,
      target.assessmentHash,
      nextClientMarkedAt,
      onSessionExpired,
    ]
  );

  const handleToggleReview = useCallback(
    async (question: AssessmentDetailQuestion) => {
      if (completed || reviewingHash) return;
      setActionError(null);
      const nextFlag = !question.marked_for_review;
      setReviewingHash(question.hash);
      try {
        await toggleAssessmentReview(
          session.access_token,
          target.courseHash,
          target.assessmentHash,
          question.hash,
          nextFlag
        );
        setDetails((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            questions: prev.questions.map((q) =>
              q.hash === question.hash ? { ...q, marked_for_review: nextFlag } : q
            ),
          };
        });
      } catch (err) {
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setActionError(formatDisplayError(err));
      } finally {
        setReviewingHash(null);
      }
    },
    [
      completed,
      reviewingHash,
      session.access_token,
      target.courseHash,
      target.assessmentHash,
      onSessionExpired,
    ]
  );

  const handleConfirmSubmit = useCallback(async () => {
    if (submitting || completed) return;
    setActionError(null);
    setSubmitting(true);
    try {
      const updated = await submitAssessment(
        session.access_token,
        target.courseHash,
        target.assessmentHash
      );
      setDetails(updated);
      setConfirmOpen(false);
      setCurrentIndex(0);
      onSubmitted?.(updated);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      setConfirmOpen(false);
      setActionError(formatDisplayError(err));
    } finally {
      setSubmitting(false);
    }
  }, [
    submitting,
    completed,
    session.access_token,
    target.courseHash,
    target.assessmentHash,
    onSubmitted,
    onSessionExpired,
  ]);

  const title = details?.title || target.title;
  const courseName = details?.course_name || target.courseName || 'QUIZ';
  const durationText = formatDuration(details?.remaining_duration);
  const currentAnswered = currentQuestion ? isQuestionAnswered(currentQuestion) : false;
  const isBusySaving = Boolean(
    currentQuestion &&
      (savingQuestionHash === currentQuestion.hash || clearingHash === currentQuestion.hash)
  );
  const hasProctorGate = Boolean(
    details && !completed && (details.is_proctored_exam || details.requires_exam_code)
  );

  const isTauri =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__);

  return (
    <motion.div
      className="predict-overlay qz-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      transition={FLUID_SPRING}
    >
      <div
        className={`predict-topbar${isTauri ? ' is-tauri' : ''}`}
        data-tauri-drag-region
      >
        <div className="predict-topbar-left">
          <button type="button" className="predict-back-btn pressable" onClick={onClose}>
            <ArrowLeft size={14} />
            <span>{target.backLabel || 'Back'}</span>
          </button>
          <span className="predict-topbar-divider" aria-hidden="true" />
          <span className="predict-topbar-title">Quiz</span>
        </div>

        <div className="predict-topbar-right">
          {details && totalQuestions > 0 && (
            <span className="qz-topbar-progress">
              {completed && stats.hasAnswerKey
                ? `${stats.correct} / ${totalQuestions} correct`
                : `${stats.answered} / ${totalQuestions} answered`}
            </span>
          )}
          <button
            type="button"
            className="predict-close-btn pressable"
            aria-label="Refresh quiz"
            title="Refresh quiz"
            disabled={loading || submitting}
            onClick={() => loadDetails(false)}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="predict-close-btn pressable"
            aria-label="Close quiz"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="predict-scroll qz-scroll">
        <div className="qz-container">
          <header className="qz-hero">
            <div className="qz-hero-top">
              <div className="aq-hero-badges">
                <span className="aq-kicker">{courseName.toUpperCase()}</span>
                {completed ? (
                  <span className="aq-meta-chip is-done">Completed</span>
                ) : (
                  durationText && <span className="aq-meta-chip">{durationText}</span>
                )}
                {details?.max_marks ? (
                  <span className="aq-meta-chip">{formatNumber(details.max_marks)} marks</span>
                ) : null}
              </div>

              {details && totalQuestions > 0 && (
                <span className="aq-hero-points">
                  {completed && stats.hasAnswerKey
                    ? `${stats.correct}/${totalQuestions} correct`
                    : `${stats.answered}/${totalQuestions} answered`}
                </span>
              )}
            </div>

            <h1 className="aq-title">{title}</h1>
            {details?.sub_title && <p className="aq-syllabus">{details.sub_title}</p>}

            {hasProctorGate && (
              <div className="qz-gate-banner">
                <ShieldAlert size={15} />
                <span>
                  This quiz is marked as proctored or requires an exam code. Open it on Newton if
                  submission is blocked.
                </span>
                <button
                  type="button"
                  className="aq-fallback-btn pressable"
                  onClick={() =>
                    openQuizWindow(target.courseHash, target.assessmentHash, title).catch(() => {})
                  }
                >
                  <ExternalLink size={12} />
                  <span>Open on Newton</span>
                </button>
              </div>
            )}
          </header>

          {error && (
            <div className="aq-error-block">
              <ErrorBanner
                message={error}
                retrying={loading}
                onRetry={() => loadDetails(false)}
              />
              <button
                type="button"
                className="aq-fallback-btn pressable"
                onClick={() =>
                  openQuizWindow(target.courseHash, target.assessmentHash, title).catch(() => {})
                }
              >
                <ExternalLink size={13} />
                <span>Open quiz page on Newton</span>
              </button>
            </div>
          )}

          <AnimatePresence initial={false}>
            {actionError && (
              <motion.div
                key="qz-action-error"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={TACTILE_SPRING}
              >
                <div className="aq-action-error" role="alert">
                  <span>{actionError}</span>
                  <button
                    type="button"
                    className="aq-action-error-close"
                    aria-label="Dismiss error"
                    onClick={() => setActionError(null)}
                  >
                    <X size={13} />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {loading && !details ? (
            <div className="qz-loading" aria-busy="true">
              <Loader2 size={17} className="spin" />
              <span>Loading quiz questions…</span>
            </div>
          ) : !error && totalQuestions === 0 ? (
            <div className="aq-empty">
              {completed
                ? 'Quiz completed. Question review is not available.'
                : 'No questions were returned for this quiz.'}
            </div>
          ) : (
            currentQuestion && (
              <>
                <nav className="qz-palette" aria-label="Question navigator">
                  {questions.map((q, idx) => {
                    const isActive = idx === currentIndex;
                    const review = getQuestionReviewResult(q);

                    let stateClass = '';
                    if (completed && review.hasKey) {
                      stateClass = review.isCorrect
                        ? ' is-correct'
                        : review.isWrong
                          ? ' is-wrong'
                          : '';
                    } else if (!completed && review.answered) {
                      stateClass = ' is-answered';
                    }

                    return (
                      <button
                        key={q.hash}
                        type="button"
                        className={`qz-palette-btn${stateClass}${q.marked_for_review ? ' is-flagged' : ''}${isActive ? ' is-active' : ''}`}
                        aria-current={isActive ? 'true' : undefined}
                        aria-label={`Question ${idx + 1}${review.answered ? ', answered' : ''}${q.marked_for_review ? ', marked for review' : ''}${completed && review.hasKey ? (review.isCorrect ? ', correct' : review.isWrong ? ', incorrect' : ', unattempted') : ''}`}
                        onClick={() => setCurrentIndex(idx)}
                      >
                        <span>{idx + 1}</span>
                        {!completed && q.marked_for_review && (
                          <span className="qz-flag-dot" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </nav>

                <AnimatePresence mode="wait" initial={false}>
                  <motion.section
                    key={currentQuestion.hash}
                    className="qz-card"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    transition={TACTILE_SPRING}
                  >
                    <div className="qz-card-head">
                      <div className="qz-card-head-left">
                        <span className="qz-question-kicker">
                          Question {currentIndex + 1} of {totalQuestions}
                        </span>
                        {currentQuestion.total_marks ? (
                          <span className="aq-meta-chip">
                            {formatNumber(currentQuestion.total_marks)} mark
                            {currentQuestion.total_marks === 1 ? '' : 's'}
                          </span>
                        ) : null}
                      </div>

                      {!completed && (
                        <div className="qz-card-head-actions">
                          <button
                            type="button"
                            disabled={reviewingHash === currentQuestion.hash}
                            className={`qz-tool-btn pressable${currentQuestion.marked_for_review ? ' is-flagged' : ''}`}
                            onClick={() => handleToggleReview(currentQuestion)}
                          >
                            {reviewingHash === currentQuestion.hash ? (
                              <Loader2 size={13} className="spin" />
                            ) : (
                              <Flag size={13} />
                            )}
                            <span>
                              {currentQuestion.marked_for_review ? 'Marked' : 'Mark for review'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={!currentAnswered || isBusySaving}
                            className="qz-tool-btn pressable"
                            onClick={() => handleClearSelection(currentQuestion)}
                          >
                            {clearingHash === currentQuestion.hash ? (
                              <Loader2 size={13} className="spin" />
                            ) : (
                              <Eraser size={13} />
                            )}
                            <span>Clear</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="qz-question-body">
                      {currentQuestion.question_type !== 3 && currentQuestion.question_text && (
                        <SafeRichText
                          html={currentQuestion.question_text}
                          className="qz-question-text"
                        />
                      )}
                      {isSafeHttpUrl(currentQuestion.question_thumbnail) && (
                        <img
                          src={currentQuestion.question_thumbnail}
                          alt="Question attachment"
                          className="qz-question-img"
                          loading="lazy"
                        />
                      )}
                    </div>

                    {currentQuestion.question_type === 1 && (
                      <div className="qz-options" role="radiogroup" aria-label="Answer choices">
                        {currentQuestion.choices.map((choice) => {
                          const isSelected = currentQuestion.marked_choice === choice.index;
                          const isThisSaving =
                            savingQuestionHash === currentQuestion.hash &&
                            savingChoiceIndex === choice.index;
                          const hasKey =
                            currentQuestion.correct_choice !== null &&
                            currentQuestion.correct_choice !== undefined;
                          const isCorrectOption =
                            completed && hasKey && currentQuestion.correct_choice === choice.index;
                          const isWrongSelected =
                            completed && hasKey && isSelected && !isCorrectOption;

                          return (
                            <button
                              key={choice.value}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              disabled={completed || isBusySaving}
                              className={`qz-option pressable${isSelected && !completed ? ' is-selected' : ''}${isCorrectOption ? ' is-correct' : ''}${isWrongSelected ? ' is-wrong' : ''}`}
                              onClick={() =>
                                handleSelectChoice(currentQuestion, choice.value, choice.index)
                              }
                            >
                              <span className="qz-option-badge" aria-hidden="true">
                                {isThisSaving ? (
                                  <Loader2 size={13} className="spin" />
                                ) : isCorrectOption ? (
                                  <Check size={14} strokeWidth={2.5} />
                                ) : isWrongSelected ? (
                                  <X size={14} strokeWidth={2.5} />
                                ) : (
                                  choice.value
                                )}
                              </span>

                              <span className="qz-option-content">
                                {choice.text && (
                                  <SafeRichText html={choice.text} className="qz-option-text" />
                                )}
                                {isSafeHttpUrl(choice.image) && (
                                  <img
                                    src={choice.image}
                                    alt={`Option ${choice.value}`}
                                    className="qz-option-img"
                                    loading="lazy"
                                  />
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {currentQuestion.question_type === 2 && (() => {
                      const review = getQuestionReviewResult(currentQuestion);
                      const submittedValue = (
                        currentQuestion.input_puzzle_answer ??
                        (typeof currentQuestion.input_answer === 'string'
                          ? currentQuestion.input_answer
                          : '')
                      ).trim();

                      if (completed) {
                        return (
                          <div className="qz-puzzle-review">
                            <div
                              className={`qz-puzzle-answer-box${
                                review.hasKey
                                  ? review.isCorrect
                                    ? ' is-correct'
                                    : review.isWrong
                                      ? ' is-wrong'
                                      : ''
                                  : ''
                              }`}
                            >
                              <span className="qz-option-badge" aria-hidden="true">
                                {review.hasKey && review.isCorrect ? (
                                  <Check size={14} strokeWidth={2.5} />
                                ) : review.hasKey && review.isWrong ? (
                                  <X size={14} strokeWidth={2.5} />
                                ) : (
                                  '—'
                                )}
                              </span>
                              <span className="qz-puzzle-answer-value">
                                {submittedValue || 'No answer submitted'}
                              </span>
                            </div>
                            {currentQuestion.correct_answer && (
                              <p className="qz-answer-key">
                                Correct answer: <strong>{currentQuestion.correct_answer}</strong>
                              </p>
                            )}
                          </div>
                        );
                      }

                      return (
                        <div className="qz-input-wrap">
                          <input
                            type="text"
                            className="qz-text-input"
                            placeholder="Enter your answer…"
                            value={puzzleDraft}
                            disabled={isBusySaving}
                            onChange={(e) => setPuzzleDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !isBusySaving) {
                                handleSavePuzzleAnswer(currentQuestion, puzzleDraft);
                              }
                            }}
                          />
                          <button
                            type="button"
                            disabled={isBusySaving}
                            className="aq-attempt-btn is-primary pressable"
                            onClick={() => handleSavePuzzleAnswer(currentQuestion, puzzleDraft)}
                          >
                            {savingQuestionHash === currentQuestion.hash ? (
                              <>
                                <Loader2 size={13} className="spin" />
                                <span>Saving…</span>
                              </>
                            ) : (
                              <span>Save Answer</span>
                            )}
                          </button>
                        </div>
                      );
                    })()}

                    {currentQuestion.question_type === 3 && (() => {
                      const userMap = getStructuredAnswerMap(currentQuestion);
                      const mappings = currentQuestion.key_value_correct_answer_mappings ?? [];
                      const expectedByName: Record<string, string> = {};
                      for (const m of mappings) {
                        if (m.correct_answer !== null && m.correct_answer !== undefined) {
                          expectedByName[m.name] = m.correct_answer;
                        }
                      }
                      const hasKey = mappings.length > 0;
                      const wrongMappings = mappings.filter((m) => {
                        const actual = (userMap[m.name] ?? '').trim();
                        const expected = (m.correct_answer ?? '').trim();
                        return !actual || actual !== expected;
                      });

                      return (
                        <div className="qz-blanks-wrap">
                          <SafeRichText
                            html={currentQuestion.question_text}
                            className="qz-question-text qz-blanks-sentence"
                            renderBlank={(name, blankKey) => {
                              if (completed) {
                                const actual = (userMap[name] ?? '').trim();
                                const expected = expectedByName[name]?.trim();
                                const isRight = Boolean(hasKey && actual && expected !== undefined && actual === expected);
                                const isWrong = Boolean(hasKey && (!actual || actual !== expected));
                                return (
                                  <span
                                    key={blankKey}
                                    className={`qz-blank-pill${isRight ? ' is-correct' : isWrong ? ' is-wrong' : ''}`}
                                  >
                                    {isRight ? (
                                      <Check size={12} strokeWidth={2.6} />
                                    ) : isWrong ? (
                                      <X size={12} strokeWidth={2.6} />
                                    ) : null}
                                    <span>{actual || '—'}</span>
                                  </span>
                                );
                              }

                              return (
                                <input
                                  key={blankKey}
                                  type="text"
                                  className="qz-blank-input"
                                  placeholder={name}
                                  aria-label={`Blank ${name}`}
                                  value={blanksDraft[name] ?? ''}
                                  disabled={isBusySaving}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setBlanksDraft((prev) => ({ ...prev, [name]: val }));
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !isBusySaving) {
                                      handleSaveStructuredAnswer(currentQuestion, blanksDraft);
                                    }
                                  }}
                                />
                              );
                            }}
                          />

                          {!completed && (
                            <div className="qz-blanks-actions">
                              <button
                                type="button"
                                disabled={isBusySaving}
                                className="aq-attempt-btn is-primary pressable"
                                onClick={() =>
                                  handleSaveStructuredAnswer(currentQuestion, blanksDraft)
                                }
                              >
                                {savingQuestionHash === currentQuestion.hash ? (
                                  <>
                                    <Loader2 size={13} className="spin" />
                                    <span>Saving…</span>
                                  </>
                                ) : (
                                  <span>Save Answer</span>
                                )}
                              </button>
                            </div>
                          )}

                          {completed && hasKey && wrongMappings.length > 0 && (
                            <div className="qz-key-box">
                              <span className="aq-detail-label">
                                {wrongMappings.length === 1 ? 'Correct answer' : 'Correct answers'}
                              </span>
                              <div className="qz-key-list">
                                {wrongMappings.map((m) => (
                                  <div key={m.name} className="qz-key-row">
                                    <span className="qz-key-name">{m.display_text || m.name}</span>
                                    <strong className="qz-key-val">{m.correct_answer ?? '—'}</strong>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {currentQuestion.question_type === 4 && (() => {
                      const { leftItems, rightItems } = getResolvedMatchColumns(currentQuestion);
                      const userPairs = getStructuredAnswerMap(currentQuestion);
                      const mappings = currentQuestion.key_value_correct_answer_mappings ?? [];
                      const expectedById: Record<string, string> = {};
                      for (const m of mappings) {
                        if (m.correct_answer !== null && m.correct_answer !== undefined) {
                          expectedById[m.name] = m.correct_answer;
                        }
                      }
                      const hasKey = mappings.length > 0;

                      if (leftItems.length === 0 || rightItems.length === 0) {
                        return (
                          <div className="qz-unsupported">
                            <p>Could not load match options for this question.</p>
                            <button
                              type="button"
                              className="aq-fallback-btn pressable"
                              onClick={() =>
                                openQuizWindow(target.courseHash, target.assessmentHash, title).catch(
                                  () => {}
                                )
                              }
                            >
                              <ExternalLink size={13} />
                              <span>Open on Newton</span>
                            </button>
                          </div>
                        );
                      }

                      return (
                        <div className="qz-match-wrap">
                          <div className="qz-match-bank">
                            <span className="aq-detail-label">Options</span>
                            <div className="qz-match-chips">
                              {rightItems.map((r, idx) => (
                                <span key={`${idx}-${r.text}`} className="qz-match-chip">
                                  {r.text}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="qz-match-rows">
                            {leftItems.map((left, idx) => {
                              const selected = userPairs[left.identifier] ?? '';
                              const expected = expectedById[left.identifier];
                              const isRight = Boolean(
                                completed && hasKey && selected && expected !== undefined && selected === expected
                              );
                              const isWrong = Boolean(
                                completed && hasKey && (!selected || selected !== expected)
                              );

                              return (
                                <div
                                  key={left.identifier}
                                  className={`qz-match-row${isRight ? ' is-correct' : isWrong ? ' is-wrong' : ''}`}
                                >
                                  <span className="qz-match-index" aria-hidden="true">
                                    {isRight ? (
                                      <Check size={13} strokeWidth={2.6} />
                                    ) : isWrong ? (
                                      <X size={13} strokeWidth={2.6} />
                                    ) : (
                                      idx + 1
                                    )}
                                  </span>

                                  <span className="qz-match-left">{left.text}</span>

                                  <div className="qz-match-right">
                                    {completed ? (
                                      <div className="qz-match-review-val">
                                        <span className={selected ? 'qz-match-picked' : 'qz-match-empty'}>
                                          {selected || 'No match selected'}
                                        </span>
                                        {isWrong && expected && (
                                          <span className="qz-match-expected">
                                            Correct: <strong>{expected}</strong>
                                          </span>
                                        )}
                                      </div>
                                    ) : (
                                      <div className="qz-match-select-wrap">
                                        <select
                                          className="qz-match-select"
                                          aria-label={`Match for ${left.text}`}
                                          value={selected}
                                          disabled={isBusySaving}
                                          onChange={(e) => {
                                            const nextVal = e.target.value;
                                            const nextPairs = { ...userPairs };
                                            if (nextVal) {
                                              nextPairs[left.identifier] = nextVal;
                                            } else {
                                              delete nextPairs[left.identifier];
                                            }
                                            handleSaveStructuredAnswer(currentQuestion, nextPairs);
                                          }}
                                        >
                                          <option value="">Select match…</option>
                                          {rightItems.map((r, rIdx) => (
                                            <option key={`${rIdx}-${r.text}`} value={r.text}>
                                              {r.text}
                                            </option>
                                          ))}
                                        </select>
                                        <ChevronDown size={14} className="qz-match-chevron" aria-hidden="true" />
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {completed && hasKey && (
                            <div className="qz-key-box">
                              <span className="aq-detail-label">Correct pairs</span>
                              <div className="qz-key-list">
                                {mappings.map((m) => (
                                  <div key={m.name} className="qz-key-row">
                                    <span className="qz-key-name">{m.display_text || m.name}</span>
                                    <strong className="qz-key-val">{m.correct_answer ?? '—'}</strong>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {currentQuestion.question_type < 1 || currentQuestion.question_type > 4 ? (
                      <div className="qz-unsupported">
                        <p>
                          This question format is not yet editable inside Tohu. You can complete it
                          on Newton.
                        </p>
                        <button
                          type="button"
                          className="aq-fallback-btn pressable"
                          onClick={() =>
                            openQuizWindow(target.courseHash, target.assessmentHash, title).catch(
                              () => {}
                            )
                          }
                        >
                          <ExternalLink size={13} />
                          <span>Open on Newton</span>
                        </button>
                      </div>
                    ) : null}

                    {completed && currentQuestion.correct_choice_explanation && (
                      <div className="qz-explanation">
                        <span className="aq-detail-label">Explanation</span>
                        <SafeRichText html={currentQuestion.correct_choice_explanation} />
                      </div>
                    )}

                    {completed && (() => {
                      const review = getQuestionReviewResult(currentQuestion);
                      if (!review.hasKey) return null;

                      if (currentQuestion.question_type === 1 && currentQuestion.correct_choice) {
                        return (
                          <div
                            className={`qz-verdict${review.isCorrect ? ' is-correct' : ' is-wrong'}`}
                          >
                            {review.isCorrect ? (
                              <>
                                <CheckCircle2 size={15} />
                                <span>Correct answer selected</span>
                              </>
                            ) : review.answered ? (
                              <>
                                <XCircle size={15} />
                                <span>
                                  Incorrect · Correct choice is{' '}
                                  {String.fromCharCode(64 + currentQuestion.correct_choice)}
                                </span>
                              </>
                            ) : (
                              <>
                                <XCircle size={15} />
                                <span>
                                  Not attempted · Correct choice is{' '}
                                  {String.fromCharCode(64 + currentQuestion.correct_choice)}
                                </span>
                              </>
                            )}
                          </div>
                        );
                      }

                      if (currentQuestion.question_type === 2 && currentQuestion.correct_answer) {
                        return (
                          <div
                            className={`qz-verdict${review.isCorrect ? ' is-correct' : ' is-wrong'}`}
                          >
                            {review.isCorrect ? (
                              <>
                                <CheckCircle2 size={15} />
                                <span>Correct answer</span>
                              </>
                            ) : review.answered ? (
                              <>
                                <XCircle size={15} />
                                <span>
                                  Incorrect · Correct answer is {currentQuestion.correct_answer}
                                </span>
                              </>
                            ) : (
                              <>
                                <XCircle size={15} />
                                <span>
                                  Not attempted · Correct answer is {currentQuestion.correct_answer}
                                </span>
                              </>
                            )}
                          </div>
                        );
                      }

                      if (currentQuestion.question_type === 3 || currentQuestion.question_type === 4) {
                        const noun = currentQuestion.question_type === 4 ? 'pairs matched' : 'blanks correct';
                        return (
                          <div
                            className={`qz-verdict${review.isCorrect ? ' is-correct' : ' is-wrong'}`}
                          >
                            {review.isCorrect ? (
                              <>
                                <CheckCircle2 size={15} />
                                <span>
                                  {currentQuestion.question_type === 4
                                    ? 'All pairs matched correctly'
                                    : 'Correct answer'}
                                </span>
                              </>
                            ) : review.answered ? (
                              <>
                                <XCircle size={15} />
                                <span>
                                  Incorrect · {review.correctCount ?? 0}/{review.totalKeyCount ?? 0}{' '}
                                  {noun}
                                </span>
                              </>
                            ) : (
                              <>
                                <XCircle size={15} />
                                <span>Not attempted</span>
                              </>
                            )}
                          </div>
                        );
                      }

                      return null;
                    })()}
                  </motion.section>
                </AnimatePresence>
              </>
            )
          )}
        </div>
      </div>

      {details && totalQuestions > 0 && (
        <footer className="qz-footer">
          <div className="qz-footer-inner">
            <div className="qz-footer-nav">
              <button
                type="button"
                className="qz-nav-btn pressable"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
              >
                <ChevronLeft size={15} />
                <span>Previous</span>
              </button>

              <span className="qz-footer-count">
                {currentIndex + 1} / {totalQuestions}
              </span>

              <button
                type="button"
                className="qz-nav-btn pressable"
                disabled={currentIndex >= totalQuestions - 1}
                onClick={() =>
                  setCurrentIndex((prev) => Math.min(totalQuestions - 1, prev + 1))
                }
              >
                <span>Next</span>
                <ChevronRight size={15} />
              </button>
            </div>

            {completed ? (
              <button type="button" className="aq-attempt-btn is-completed pressable" onClick={onClose}>
                <CheckCircle2 size={14} />
                <span>Done</span>
              </button>
            ) : (
              <button
                type="button"
                className="qz-submit-btn pressable"
                disabled={submitting || isBusySaving}
                onClick={() => setConfirmOpen(true)}
              >
                <Send size={13} />
                <span>Submit Quiz</span>
              </button>
            )}
          </div>
        </footer>
      )}

      <AnimatePresence>
        {confirmOpen && (
          <motion.div
            key="qz-confirm-backdrop"
            className="qz-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !submitting) setConfirmOpen(false);
            }}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Submit quiz confirmation"
              className="qz-modal"
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={TACTILE_SPRING}
            >
              <div className="qz-modal-top">
                <button
                  type="button"
                  className="qz-modal-back-btn pressable"
                  disabled={submitting}
                  onClick={() => setConfirmOpen(false)}
                >
                  <ArrowLeft size={12} />
                  <span>Back to quiz</span>
                </button>
              </div>
              <span className="aq-kicker">CONFIRM SUBMISSION</span>
              <h2 className="qz-modal-title">Submit this quiz?</h2>
              <p className="qz-modal-desc">
                Once submitted, your answers are finalized on Newton School.
              </p>

              <div className="qz-modal-stats">
                <div className="qz-modal-stat">
                  <span className="qz-modal-stat-num">{stats.answered}</span>
                  <span className="qz-modal-stat-label">Answered</span>
                </div>
                <div className="qz-modal-stat">
                  <span className="qz-modal-stat-num">{stats.unanswered}</span>
                  <span className="qz-modal-stat-label">Unanswered</span>
                </div>
                <div className="qz-modal-stat">
                  <span className="qz-modal-stat-num">{stats.flagged}</span>
                  <span className="qz-modal-stat-label">For review</span>
                </div>
              </div>

              <div className="qz-modal-actions">
                <button
                  type="button"
                  className="qz-nav-btn pressable"
                  disabled={submitting}
                  onClick={() => setConfirmOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="qz-submit-btn pressable"
                  disabled={submitting}
                  onClick={handleConfirmSubmit}
                >
                  {submitting ? (
                    <>
                      <Loader2 size={13} className="spin" />
                      <span>Submitting…</span>
                    </>
                  ) : (
                    <>
                      <Send size={13} />
                      <span>Confirm &amp; Submit</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
