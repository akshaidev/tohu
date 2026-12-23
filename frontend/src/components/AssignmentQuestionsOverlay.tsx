import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  X,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import { ErrorBanner } from './ErrorBanner';
import {
  fetchAssignmentDetails,
  openAssignmentQuestionPlayground,
  openAssignmentWindow,
  type AssignmentDetailQuestion,
  type AssignmentDetailResponse,
} from '../services/bridge';
import { formatDisplayError, isUnauthorizedError } from '../services/errors';
import type { AuthSession } from '../services/session';

export interface SelectedAssignmentTarget {
  courseHash: string;
  assignmentHash: string;
  title: string;
  courseName?: string;
  backLabel?: string;
}

interface AssignmentQuestionsOverlayProps {
  session: AuthSession;
  target: SelectedAssignmentTarget;
  onClose: () => void;
  onSessionExpired: () => void;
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

function formatDeadline(value?: string | number | null): string | null {
  const ms = toTimestampMs(value);
  if (ms === null) return null;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getDifficultyMeta(difficultyType?: number | null): {
  label: string;
  tone: 'easy' | 'medium' | 'hard' | 'neutral';
} | null {
  switch (difficultyType) {
    case 1:
    case 2:
      return { label: 'Easy', tone: 'easy' };
    case 3:
      return { label: 'Medium', tone: 'medium' };
    case 4:
    case 5:
      return { label: 'Hard', tone: 'hard' };
    default:
      return null;
  }
}

function formatPoints(value?: number | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '0';
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, '');
}

function normalizeMathText(raw: string): string {
  return raw
    .replace(/\\le(?:q)?\b/g, '≤')
    .replace(/\\ge(?:q)?\b/g, '≥')
    .replace(/\\ne(?:q)?\b/g, '≠')
    .replace(/\\lt\b/g, '<')
    .replace(/\\gt\b/g, '>')
    .replace(/\\times\b/g, '×')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\dots|\\ldots/g, '…')
    .replace(/\\_/g, '_')
    .replace(/\^\{([^}]+)\}/g, '^$1')
    .replace(/\\text\{([^}]+)\}/g, '$1')
    .trim();
}

function extractPlainPreview(html?: string | null): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('inlinemath, blockmath').forEach((el) => {
    el.textContent = ` ${normalizeMathText(el.textContent ?? '')} `;
  });
  return (doc.body.textContent ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BLOCK_TAGS = new Set(['p', 'div', 'ul', 'ol', 'li', 'pre', 'blockquote', 'h1', 'h2', 'h3', 'h4']);
const DROP_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'noscript']);

function renderSafeNode(node: ChildNode, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? '').replace(/\u00a0/g, ' ');
    return text ? <Fragment key={key}>{text}</Fragment> : null;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (DROP_TAGS.has(tag)) {
    return null;
  }

  if (tag === 'br') {
    return <br key={key} />;
  }

  if (tag === 'inlinemath' || tag === 'blockmath') {
    return (
      <span key={key} className={tag === 'blockmath' ? 'aq-block-math' : 'aq-inline-math'}>
        {normalizeMathText(el.textContent ?? '')}
      </span>
    );
  }

  const children = Array.from(el.childNodes).map((child, idx) =>
    renderSafeNode(child, `${key}-${idx}`)
  );

  if (tag === 'strong' || tag === 'b') return <strong key={key}>{children}</strong>;
  if (tag === 'em' || tag === 'i') return <em key={key}>{children}</em>;
  if (tag === 'code') return <code key={key}>{children}</code>;
  if (tag === 'pre') return <pre key={key}>{children}</pre>;
  if (tag === 'ul') return <ul key={key}>{children}</ul>;
  if (tag === 'ol') return <ol key={key}>{children}</ol>;
  if (tag === 'li') return <li key={key}>{children}</li>;
  if (tag === 'sup') return <sup key={key}>{children}</sup>;
  if (tag === 'sub') return <sub key={key}>{children}</sub>;

  if (BLOCK_TAGS.has(tag) || tag === 'p') {
    return <p key={key}>{children}</p>;
  }

  return <Fragment key={key}>{children}</Fragment>;
}

function SafeRichText({ html, className }: { html: string; className?: string }) {
  const content = useMemo(() => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const nodes = Array.from(doc.body.childNodes);
    return nodes.map((node, idx) => renderSafeNode(node, `n-${idx}`));
  }, [html]);

  return <div className={className ? `aq-rich-text ${className}` : 'aq-rich-text'}>{content}</div>;
}

function getActionLabel(q: AssignmentDetailQuestion): string {
  if (q.hide_playground) return 'Unavailable';
  if (q.completed) return 'Your Solution';
  if (q.started) return 'Complete Now';
  return 'Attempt Now';
}

export function AssignmentQuestionsOverlay({
  session,
  target,
  onClose,
  onSessionExpired,
}: AssignmentQuestionsOverlayProps) {
  const [details, setDetails] = useState<AssignmentDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [openingHash, setOpeningHash] = useState<string | null>(null);
  const [expandedHashes, setExpandedHashes] = useState<Record<string, boolean>>({});
  const openedAnyRef = useRef(false);
  const loadingRef = useRef(false);

  const loadDetails = useCallback(
    async (silent = false) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const data = await fetchAssignmentDetails(
          session.access_token,
          target.courseHash,
          target.assignmentHash
        );
        setDetails(data);
        setError(null);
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
    [session.access_token, target.courseHash, target.assignmentHash, onSessionExpired]
  );

  useEffect(() => {
    setDetails(null);
    setExpandedHashes({});
    setActionError(null);
    openedAnyRef.current = false;
    loadDetails(false);
  }, [loadDetails]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    function handleWindowFocus() {
      if (openedAnyRef.current) {
        loadDetails(true);
      }
    }
    window.addEventListener('focus', handleWindowFocus);
    return () => window.removeEventListener('focus', handleWindowFocus);
  }, [loadDetails]);

  const handleOpenQuestion = useCallback(
    async (question: AssignmentDetailQuestion) => {
      if (openingHash || question.hide_playground) return;
      setActionError(null);
      setOpeningHash(question.hash);
      try {
        await openAssignmentQuestionPlayground(
          session.access_token,
          target.courseHash,
          target.assignmentHash,
          question.hash,
          question.question_title
        );
        openedAnyRef.current = true;
        setDetails((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            questions: prev.questions.map((q) =>
              q.hash === question.hash ? { ...q, started: true } : q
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
        setOpeningHash(null);
      }
    },
    [
      openingHash,
      session.access_token,
      target.courseHash,
      target.assignmentHash,
      onSessionExpired,
    ]
  );

  const toggleExpanded = useCallback((hash: string) => {
    setExpandedHashes((prev) => ({ ...prev, [hash]: !prev[hash] }));
  }, []);

  const title = details?.title || target.title;
  const courseName = details?.course_name || target.courseName || 'ASSIGNMENT';
  const deadlineLabel = formatDeadline(details?.end_timestamp);
  const deadlineMs = toTimestampMs(details?.end_timestamp);
  const isPastDeadline = deadlineMs !== null && deadlineMs < Date.now();
  const questions = details?.questions ?? [];
  const completedCount = details?.completed_questions ?? 0;
  const totalCount = details?.total_questions ?? questions.length;
  const progressPct =
    totalCount > 0 ? Math.max(0, Math.min(100, (completedCount / totalCount) * 100)) : 0;

  const totalPoints = questions.reduce((sum, q) => sum + (q.earnable_points ?? 0), 0);
  const earnedPoints = questions.reduce((sum, q) => sum + (q.earned_points ?? 0), 0);

  return (
    <motion.div
      className="predict-overlay aq-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      transition={FLUID_SPRING}
    >
      <div className="predict-topbar aq-topbar">
        <div className="predict-topbar-left">
          <button
            type="button"
            className="detail-back pressable"
            onClick={onClose}
          >
            <ArrowLeft size={15} />
            <span>{target.backLabel || 'Back'}</span>
          </button>
          <span className="predict-topbar-divider" aria-hidden="true" />
          <span className="predict-topbar-title">Assignment Questions</span>
        </div>

        <div className="predict-topbar-right">
          <button
            type="button"
            className="omen-refresh-btn pressable"
            aria-label="Refresh assignment questions"
            title="Refresh progress"
            disabled={loading}
            onClick={() => loadDetails(false)}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="omen-refresh-btn pressable"
            aria-label="Close assignment questions"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="predict-scroll aq-scroll">
        <div className="aq-container">
          <header className="aq-hero">
            <div className="aq-hero-top">
              <div className="aq-hero-badges">
                <span className="aq-kicker">{courseName.toUpperCase()}</span>
                {deadlineLabel && (
                  <span className={`aq-meta-chip${isPastDeadline && !details?.completed ? ' is-late' : ''}`}>
                    {isPastDeadline && !details?.completed ? 'After deadline · ' : 'Due '}
                    {deadlineLabel}
                  </span>
                )}
                {details?.completed && (
                  <span className="aq-meta-chip is-done">Completed</span>
                )}
              </div>

              {totalPoints > 0 && (
                <span className="aq-hero-points">
                  {formatPoints(earnedPoints)} / {formatPoints(totalPoints)} pts
                </span>
              )}
            </div>

            <h1 className="aq-title">{title}</h1>

            {details?.syllabus && (
              <p className="aq-syllabus">{details.syllabus}</p>
            )}

            {details && totalCount > 0 && (
              <div className="aq-progress-wrap">
                <div className="aq-progress-track" aria-hidden="true">
                  <motion.div
                    className="aq-progress-fill"
                    initial={{ width: 0 }}
                    animate={{ width: `${progressPct}%` }}
                    transition={FLUID_SPRING}
                  />
                </div>
                <span className="aq-progress-label">
                  {completedCount} of {totalCount} submitted
                </span>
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
                  openAssignmentWindow(target.courseHash, target.assignmentHash, title).catch(
                    () => {}
                  )
                }
              >
                <ExternalLink size={13} />
                <span>Open assignment page on Newton</span>
              </button>
            </div>
          )}

          <AnimatePresence initial={false}>
            {actionError && (
              <motion.div
                key="aq-action-error"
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
            <div className="aq-skeleton-list" aria-busy="true" aria-live="polite">
              <div className="aq-loading-row">
                <Loader2 size={16} className="spin" />
                <span>Loading questions…</span>
              </div>
              {[0, 1, 2].map((i) => (
                <div key={i} className="aq-skeleton-card" />
              ))}
            </div>
          ) : !error && questions.length === 0 ? (
            <div className="aq-empty">
              No questions are available for this assignment yet.
            </div>
          ) : (
            <div className="aq-list">
              {questions.map((question, index) => {
                const diff = getDifficultyMeta(question.difficulty_type);
                const preview = extractPlainPreview(question.question_text);
                const isExpanded = Boolean(expandedHashes[question.hash]);
                const isOpening = openingHash === question.hash;
                const isDisabled =
                  question.hide_playground || (openingHash !== null && !isOpening);
                const hasMoreDetails = Boolean(
                  question.question_text ||
                    question.input ||
                    question.output ||
                    question.constraints ||
                    question.example
                );
                const buttonLabel = getActionLabel(question);

                return (
                  <motion.article
                    key={question.hash}
                    layout="position"
                    className={`aq-card${question.completed ? ' is-completed' : question.started ? ' is-started' : ''}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      ...FLUID_SPRING,
                      delay: Math.min(index * 0.03, 0.24),
                    }}
                  >
                    <div className="aq-card-main">
                      <div className="aq-card-index" aria-hidden="true">
                        {question.completed ? (
                          <CheckCircle2 size={15} />
                        ) : (
                          <span>Q{index + 1}</span>
                        )}
                      </div>

                      <div className="aq-card-body">
                        <div className="aq-card-title-row">
                          <h2 className="aq-card-title">{question.question_title}</h2>
                          {diff && (
                            <span className={`aq-diff-pill is-${diff.tone}`}>{diff.label}</span>
                          )}
                        </div>

                        <div className="aq-card-meta">
                          {question.question_type_text && (
                            <span className="aq-meta-item">
                              <Code2 size={12} />
                              <span>{question.question_type_text}</span>
                            </span>
                          )}
                          {(question.earnable_points ?? 0) > 0 && (
                            <span className="aq-meta-item is-numeric">
                              {formatPoints(question.earned_points)} /{' '}
                              {formatPoints(question.earnable_points)} earned
                            </span>
                          )}
                          {question.number_of_test_cases !== null &&
                            question.number_of_test_cases !== undefined &&
                            question.number_of_test_cases > 0 && (
                              <span className="aq-meta-item is-numeric">
                                {question.max_test_case_passed !== null &&
                                question.max_test_case_passed !== undefined
                                  ? `${question.max_test_case_passed}/${question.number_of_test_cases} passed`
                                  : `${question.number_of_test_cases} test cases`}
                              </span>
                            )}
                          {question.completed && (
                            <span className="aq-meta-item is-good">Solved</span>
                          )}
                          {!question.completed && question.started && (
                            <span className="aq-meta-item is-progress">In progress</span>
                          )}
                        </div>

                        {preview && !isExpanded && (
                          <p className="aq-card-preview">{preview}</p>
                        )}

                        {question.topics.length > 0 && !isExpanded && (
                          <div className="aq-topics">
                            {question.topics.slice(0, 3).map((topic) => (
                              <span key={topic} className="aq-topic-chip">
                                {topic}
                              </span>
                            ))}
                          </div>
                        )}

                        <AnimatePresence initial={false}>
                          {isExpanded && hasMoreDetails && (
                            <motion.div
                              key="details"
                              className="aq-details"
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={FLUID_SPRING}
                            >
                              <div className="aq-details-inner">
                                {question.question_text && (
                                  <SafeRichText html={question.question_text} />
                                )}

                                {question.input && (
                                  <div className="aq-detail-section">
                                    <span className="aq-detail-label">Input</span>
                                    <SafeRichText html={question.input} />
                                  </div>
                                )}

                                {question.output && (
                                  <div className="aq-detail-section">
                                    <span className="aq-detail-label">Output</span>
                                    <SafeRichText html={question.output} />
                                  </div>
                                )}

                                {question.constraints && (
                                  <div className="aq-detail-section">
                                    <span className="aq-detail-label">Constraints</span>
                                    <SafeRichText html={question.constraints} />
                                  </div>
                                )}

                                {question.example && (
                                  <div className="aq-detail-section">
                                    <span className="aq-detail-label">Example</span>
                                    <SafeRichText
                                      html={question.example}
                                      className="aq-example-box"
                                    />
                                  </div>
                                )}

                                {question.topics.length > 0 && (
                                  <div className="aq-topics">
                                    {question.topics.map((topic) => (
                                      <span key={topic} className="aq-topic-chip">
                                        {topic}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>

                        {hasMoreDetails && (
                          <button
                            type="button"
                            className="aq-expand-btn"
                            aria-expanded={isExpanded}
                            onClick={() => toggleExpanded(question.hash)}
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp size={13} />
                                <span>Hide problem statement</span>
                              </>
                            ) : (
                              <>
                                <ChevronDown size={13} />
                                <span>Read problem statement</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      <div className="aq-card-action">
                        <button
                          type="button"
                          disabled={isDisabled}
                          className={`aq-attempt-btn pressable${
                            question.completed
                              ? ' is-completed'
                              : question.started
                                ? ' is-started'
                                : ' is-primary'
                          }`}
                          onClick={() => handleOpenQuestion(question)}
                        >
                          {isOpening ? (
                            <>
                              <Loader2 size={13} className="spin" />
                              <span>Opening…</span>
                            </>
                          ) : (
                            <>
                              {!question.completed && !question.hide_playground && (
                                <Play size={12} />
                              )}
                              <span>{buttonLabel}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </motion.article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
