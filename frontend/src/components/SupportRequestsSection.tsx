import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Briefcase,
  Calendar as CalendarIcon,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronRight,
  Database,
  Download,
  FileText,
  GraduationCap,
  HelpCircle,
  Home,
  IndianRupee,
  Laptop,
  Loader2,
  MessageSquare,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import { ErrorBanner } from './ErrorBanner';
import { SafeRichText } from './SafeRichText';
import {
  createUserRequest,
  downloadLectureAsset,
  fetchLearningCourses,
  fetchSupportCategories,
  fetchUserRequestContests,
  fetchUserRequestDetail,
  fetchUserRequests,
  openExternalUrl,
  postUserRequestComment,
  revealFileInFinder,
  uploadSupportFile,
  type SupportCategory,
  type SupportRequestContestRef,
  type SupportRequestCourseRef,
  type SupportRequestDetail,
  type SupportRequestPerson,
  type SupportRequestSummary,
  type SupportRequestUpload,
  type UploadedSupportFile,
} from '../services/bridge';
import { formatDisplayError, isUnauthorizedError } from '../services/errors';
import type { DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';

const REQUEST_TYPE = {
  ATTENDANCE_WAIVER: 1,
  CONTEST_WAIVER: 2,
  BULK_ATTENDANCE_WAIVER: 3,
  SUPPORT_TICKET: 4,
} as const;

const STUDENT_REASON_OPTIONS = [
  { value: 1, label: 'Remote Internship' },
  { value: 2, label: 'Onsite Internship' },
  { value: 3, label: 'Startup Waiver' },
  { value: 4, label: 'LX Waiver' },
  { value: 5, label: 'Sports' },
  { value: 6, label: 'Club' },
  { value: 7, label: 'Leave of Absence' },
  { value: 8, label: 'Other' },
] as const;

const STATUS_FILTERS = [
  { key: 'all', label: 'All', codes: [] as number[] },
  { key: 'under_review', label: 'Under Review', codes: [1, 2, 5, 6] },
  { key: 'approved', label: 'Approved', codes: [3, 7] },
  { key: 'approved_in_principle', label: 'Approved in Principle', codes: [8] },
  { key: 'rejected', label: 'Rejected', codes: [4] },
  { key: 'resolved', label: 'Resolved', codes: [9] },
] as const;

type StatusFilterKey = (typeof STATUS_FILTERS)[number]['key'];
type CreateRequestType = 1 | 2 | 4;
type CreateModalStep = 'pick_type' | 'form' | 'review' | 'success';

const WAIVER_MAX_BYTES = 10 * 1024 * 1024;
const SUPPORT_MAX_BYTES = 20 * 1024 * 1024;

interface SupportRequestsSectionProps {
  session: AuthSession;
  activeBatch: DegreeBatch | null;
  onSessionExpired: () => void;
}

function getStatusMeta(code: number): {
  label: string;
  tone: 'warning' | 'success' | 'purple' | 'error';
} {
  switch (code) {
    case 3:
      return { label: 'Approved', tone: 'success' };
    case 7:
      return { label: 'Approved (Modified)', tone: 'success' };
    case 8:
      return { label: 'Approved in Principle', tone: 'purple' };
    case 4:
      return { label: 'Rejected', tone: 'error' };
    case 9:
      return { label: 'Resolved', tone: 'success' };
    case 1:
    case 2:
    case 5:
    case 6:
    default:
      return { label: 'Under Review', tone: 'warning' };
  }
}

function getCategoryIcon(category: number) {
  switch (category) {
    case 1:
      return Database;
    case 2:
      return IndianRupee;
    case 3:
      return Briefcase;
    case 4:
      return Home;
    case 5:
      return GraduationCap;
    case 6:
      return FileText;
    case 7:
      return CalendarCheck;
    case 8:
      return Laptop;
    case 9:
    default:
      return HelpCircle;
  }
}

function getRequestTypeIcon(requestType: number) {
  if (requestType === REQUEST_TYPE.CONTEST_WAIVER) return Trophy;
  if (requestType === REQUEST_TYPE.SUPPORT_TICKET) return MessageSquare;
  return CalendarIcon;
}

function getRequestTypeLabel(req: {
  request_type: number;
  request_type_display?: string | null;
  user_request_support_ticket?: { category_label?: string | null } | null;
}): string {
  if (req.request_type === REQUEST_TYPE.SUPPORT_TICKET) {
    const cat = req.user_request_support_ticket?.category_label?.trim();
    return cat ? `Other · ${cat}` : 'Other requests';
  }
  if (req.request_type === REQUEST_TYPE.ATTENDANCE_WAIVER) return 'Attendance waiver';
  if (req.request_type === REQUEST_TYPE.CONTEST_WAIVER) return 'Missed Contest Request';
  if (req.request_type === REQUEST_TYPE.BULK_ATTENDANCE_WAIVER) return 'Bulk Attendance waiver';
  return req.request_type_display || 'Request';
}

function getRequestDetailHeading(req: {
  request_type: number;
  user_request_support_ticket?: { category_label?: string | null } | null;
}): string {
  if (req.request_type === REQUEST_TYPE.ATTENDANCE_WAIVER) return 'Attendance Waiver Request';
  if (req.request_type === REQUEST_TYPE.CONTEST_WAIVER) return 'Missed Contest Request';
  if (req.request_type === REQUEST_TYPE.BULK_ATTENDANCE_WAIVER) {
    return 'Bulk Attendance Waiver Request';
  }
  if (req.request_type === REQUEST_TYPE.SUPPORT_TICKET) {
    const cat = req.user_request_support_ticket?.category_label?.trim();
    return cat ? `Other requests (${cat})` : 'Other requests';
  }
  return 'My Request';
}

function formatPersonName(person?: SupportRequestPerson | null): string {
  if (!person) return '';
  const full = `${person.first_name ?? ''} ${person.last_name ?? ''}`.trim();
  return full || person.username || '';
}

function formatShortSubmittedDate(ts?: number | string | null): string {
  if (ts === null || ts === undefined || ts === '') return '—';
  const date = new Date(typeof ts === 'number' ? ts : /^\d+$/.test(ts) ? Number(ts) : ts);
  if (Number.isNaN(date.getTime())) return '—';
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

function formatFullDate(ts?: number | string | null): string {
  if (ts === null || ts === undefined || ts === '') return '—';
  const date = new Date(typeof ts === 'number' ? ts : /^\d+$/.test(ts) ? Number(ts) : ts);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatDateTime(ts?: number | string | null): string {
  if (ts === null || ts === undefined || ts === '') return '';
  const date = new Date(typeof ts === 'number' ? ts : /^\d+$/.test(ts) ? Number(ts) : ts);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDurationDays(start?: number | null, end?: number | null): string {
  if (!start || !end) return '—';
  const s = new Date(start);
  const e = new Date(end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return '—';
  const sDay = new Date(s.getFullYear(), s.getMonth(), s.getDate()).getTime();
  const eDay = new Date(e.getFullYear(), e.getMonth(), e.getDate()).getTime();
  const days = Math.max(1, Math.round((eDay - sDay) / 86_400_000) + 1);
  return days === 1 ? '1 day' : `${days} days`;
}

function formatDateRange(start?: number | null, end?: number | null): string {
  if (!start || !end) return '—';
  const a = formatFullDate(start);
  const b = formatFullDate(end);
  return a === b ? a : `${a} – ${b}`;
}

function formatDateInputToMs(dateStr: string): number | null {
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return d.getTime();
}

function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`;
}

function formatContestOptionDate(ts?: number | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' });
}

function formatContestTypeLabel(kind: string): string {
  if (kind === 'assignment') return 'Coding';
  if (kind === 'assessment') return 'Quiz';
  if (kind === 'integrated_assessment') return 'Exam';
  return kind || 'Contest';
}

function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

function toTimestampMs(val?: number | string | null): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return val;
  if (/^\d+$/.test(val)) return Number(val);
  const parsed = Date.parse(val);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function SupportRequestsSection({
  session,
  activeBatch,
  onSessionExpired,
}: SupportRequestsSectionProps) {
  const [requests, setRequests] = useState<SupportRequestSummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('all');

  // Detail modal state
  const [selectedRequestHash, setSelectedRequestHash] = useState<string | null>(null);
  const [detail, setDetail] = useState<SupportRequestDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Download tracking for attachments
  const [downloadingUrls, setDownloadingUrls] = useState<Record<string, boolean>>({});
  const [downloadedUrls, setDownloadedUrls] = useState<Record<string, string>>({});
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // Comment composer state
  const [commentText, setCommentText] = useState('');
  const [commentUploads, setCommentUploads] = useState<UploadedSupportFile[]>([]);
  const [commentUploadingCount, setCommentUploadingCount] = useState(0);
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const commentFileInputRef = useRef<HTMLInputElement>(null);

  // Create request modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createStep, setCreateStep] = useState<CreateModalStep>('pick_type');
  const [pickedType, setPickedType] = useState<CreateRequestType | null>(null);
  const [activeCreateType, setActiveCreateType] = useState<CreateRequestType | null>(null);
  const [submittedHash, setSubmittedHash] = useState<string | null>(null);

  // Shared form fields
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [allCourses, setAllCourses] = useState(true);
  const [selectedCourseHashes, setSelectedCourseHashes] = useState<string[]>([]);
  const [selectedContestKey, setSelectedContestKey] = useState('');
  const [contestQuery, setContestQuery] = useState('');
  const [reasonType, setReasonType] = useState<number | ''>('');
  const [selectedCategory, setSelectedCategory] = useState<number | null>(null);
  const [selectedIssueType, setSelectedIssueType] = useState<string>('');
  const [reasonText, setReasonText] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<UploadedSupportFile[]>([]);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const formFileInputRef = useRef<HTMLInputElement>(null);

  // Dynamic options
  const [learningCourses, setLearningCourses] = useState<SupportRequestCourseRef[] | null>(null);
  const [coursesLoading, setCoursesLoading] = useState(false);
  const [coursesError, setCoursesError] = useState<string | null>(null);

  const [contests, setContests] = useState<SupportRequestContestRef[] | null>(null);
  const [contestsLoading, setContestsLoading] = useState(false);
  const [contestsError, setContestsError] = useState<string | null>(null);

  const [categories, setCategories] = useState<SupportCategory[] | null>(null);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    if (!activeBatch) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchUserRequests(session.access_token, activeBatch.hash);
      setRequests(data);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      setError(formatDisplayError(err));
    } finally {
      setLoading(false);
    }
  }, [activeBatch, session.access_token, onSessionExpired]);

  useEffect(() => {
    setRequests(null);
    setSelectedRequestHash(null);
    setDetail(null);
    setCreateOpen(false);
    setLearningCourses(null);
    setContests(null);
    setStatusFilter('all');
    if (activeBatch) {
      loadRequests();
    }
  }, [activeBatch, loadRequests]);

  const loadDetail = useCallback(
    async (hash: string) => {
      setDetailLoading(true);
      setDetailError(null);
      setDownloadError(null);
      try {
        const data = await fetchUserRequestDetail(session.access_token, hash);
        setDetail(data);
      } catch (err) {
        if (isUnauthorizedError(err)) {
          onSessionExpired();
          return;
        }
        setDetailError(formatDisplayError(err));
      } finally {
        setDetailLoading(false);
      }
    },
    [session.access_token, onSessionExpired]
  );

  const openDetail = useCallback(
    (hash: string) => {
      setSelectedRequestHash(hash);
      setDetail(null);
      setCommentText('');
      setCommentUploads([]);
      setCommentError(null);
      loadDetail(hash);
    },
    [loadDetail]
  );

  const closeDetail = useCallback(() => {
    setSelectedRequestHash(null);
    setDetail(null);
    setDetailError(null);
    setCommentError(null);
    setDownloadError(null);
  }, []);

  const loadCourses = useCallback(async () => {
    if (!activeBatch) return;
    setCoursesLoading(true);
    setCoursesError(null);
    try {
      const data = await fetchLearningCourses(session.access_token, activeBatch.hash);
      setLearningCourses(data);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      // Fallback to subjects already present on activeBatch
      if (activeBatch.subjects.length > 0) {
        setLearningCourses(
          activeBatch.subjects.map((s) => ({
            hash: s.hash,
            title: s.fullName || s.name,
            short_display_name: s.name,
          }))
        );
      } else {
        setCoursesError(formatDisplayError(err));
      }
    } finally {
      setCoursesLoading(false);
    }
  }, [activeBatch, session.access_token, onSessionExpired]);

  const loadContests = useCallback(async () => {
    if (!activeBatch) return;
    setContestsLoading(true);
    setContestsError(null);
    try {
      const data = await fetchUserRequestContests(session.access_token, activeBatch.hash);
      setContests(data);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      setContestsError(formatDisplayError(err));
    } finally {
      setContestsLoading(false);
    }
  }, [activeBatch, session.access_token, onSessionExpired]);

  const loadCategories = useCallback(async () => {
    setCategoriesLoading(true);
    setCategoriesError(null);
    try {
      const data = await fetchSupportCategories(session.access_token);
      setCategories(data);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      setCategoriesError(formatDisplayError(err));
    } finally {
      setCategoriesLoading(false);
    }
  }, [session.access_token, onSessionExpired]);

  const resetCreateDraft = useCallback(() => {
    setStartDate('');
    setEndDate('');
    setAllCourses(true);
    setSelectedCourseHashes([]);
    setSelectedContestKey('');
    setContestQuery('');
    setReasonType('');
    setSelectedCategory(null);
    setSelectedIssueType('');
    setReasonText('');
    setUploadedFiles([]);
    setUploadingCount(0);
    setUploadError(null);
    setFormError(null);
    setSubmittedHash(null);
  }, []);

  const openCreateModal = useCallback(() => {
    resetCreateDraft();
    setPickedType(null);
    setActiveCreateType(null);
    setCreateStep('pick_type');
    setCreateOpen(true);
  }, [resetCreateDraft]);

  const closeCreateModal = useCallback(() => {
    if (submitting) return;
    setCreateOpen(false);
  }, [submitting]);

  const handleContinueFromTypePicker = useCallback(() => {
    if (!pickedType) return;
    resetCreateDraft();
    setActiveCreateType(pickedType);
    setCreateStep('form');
    if (pickedType === REQUEST_TYPE.ATTENDANCE_WAIVER && learningCourses === null) {
      loadCourses();
    } else if (pickedType === REQUEST_TYPE.CONTEST_WAIVER && contests === null) {
      loadContests();
    } else if (pickedType === REQUEST_TYPE.SUPPORT_TICKET && categories === null) {
      loadCategories();
    }
  }, [
    pickedType,
    resetCreateDraft,
    learningCourses,
    contests,
    categories,
    loadCourses,
    loadContests,
    loadCategories,
  ]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (createOpen) {
        if (createStep === 'review' && !submitting) {
          setCreateStep('form');
        } else {
          closeCreateModal();
        }
      } else if (selectedRequestHash) {
        closeDetail();
      }
    }
    if (!createOpen && !selectedRequestHash) return;
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [createOpen, createStep, submitting, closeCreateModal, selectedRequestHash, closeDetail]);

  const handleUploadAttachment = useCallback(
    async (
      files: FileList | null,
      options: {
        maxPerFile: number;
        maxTotal?: number;
        existingFiles: UploadedSupportFile[];
        setFiles: React.Dispatch<React.SetStateAction<UploadedSupportFile[]>>;
        setCount: React.Dispatch<React.SetStateAction<number>>;
        setErr: React.Dispatch<React.SetStateAction<string | null>>;
      }
    ) => {
      if (!files || files.length === 0) return;
      options.setErr(null);

      const list = Array.from(files);
      const validFiles: File[] = [];
      let runningTotal = options.existingFiles.reduce((sum, f) => sum + f.size_bytes, 0);
      const maxLabel = options.maxPerFile === SUPPORT_MAX_BYTES ? '20 MB' : '10 MB';

      for (const file of list) {
        if (!isPdfFile(file) || file.size > options.maxPerFile) {
          options.setErr(`Only PDF files up to ${maxLabel} can be uploaded.`);
          continue;
        }
        if (options.maxTotal && runningTotal + file.size > options.maxTotal) {
          options.setErr('Your files can be up to 20 MB in total. Remove a file and try again.');
          continue;
        }
        runningTotal += file.size;
        validFiles.push(file);
      }

      if (validFiles.length === 0) return;

      options.setCount((c) => c + validFiles.length);
      for (const file of validFiles) {
        try {
          const uploaded = await uploadSupportFile(session.access_token, file);
          options.setFiles((prev) => [...prev, uploaded]);
        } catch (err) {
          if (isUnauthorizedError(err)) {
            onSessionExpired();
            return;
          }
          options.setErr(formatDisplayError(err));
        } finally {
          options.setCount((c) => Math.max(0, c - 1));
        }
      }
    },
    [session.access_token, onSessionExpired]
  );

  const handleDownloadUpload = useCallback(async (upload: SupportRequestUpload) => {
    const url = upload.url?.trim();
    if (!url) return;
    setDownloadError(null);

    const saved = downloadedUrls[url];
    if (saved) {
      try {
        await revealFileInFinder(saved);
        return;
      } catch (err) {
        if (String(err) !== 'FILE_NOT_FOUND') {
          setDownloadError(formatDisplayError(err));
          return;
        }
        setDownloadedUrls((prev) => {
          const next = { ...prev };
          delete next[url];
          return next;
        });
      }
    }

    setDownloadingUrls((prev) => ({ ...prev, [url]: true }));
    try {
      const path = await downloadLectureAsset(url, upload.name || 'supporting-document.pdf');
      setDownloadedUrls((prev) => ({ ...prev, [url]: path }));
    } catch (err) {
      // Fallback to opening in system browser if download fails
      try {
        await openExternalUrl(url);
      } catch {
        setDownloadError(formatDisplayError(err));
      }
    } finally {
      setDownloadingUrls((prev) => {
        const next = { ...prev };
        delete next[url];
        return next;
      });
    }
  }, [downloadedUrls]);

  const handlePostComment = useCallback(async () => {
    if (!detail || commentSubmitting || commentUploadingCount > 0) return;
    if (!commentText.trim() && commentUploads.length === 0) {
      setCommentError('Please add a comment or attachment.');
      return;
    }

    setCommentError(null);
    setCommentSubmitting(true);
    try {
      const posted = await postUserRequestComment(
        session.access_token,
        detail.hash,
        commentText.trim(),
        commentUploads.map((f) => f.hash)
      );
      setCommentText('');
      setCommentUploads([]);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              comments: [posted, ...prev.comments],
            }
          : prev
      );
      loadDetail(detail.hash);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      setCommentError(formatDisplayError(err));
    } finally {
      setCommentSubmitting(false);
    }
  }, [
    detail,
    commentSubmitting,
    commentUploadingCount,
    commentText,
    commentUploads,
    session.access_token,
    onSessionExpired,
    loadDetail,
  ]);

  const selectedCategoryObj = useMemo(
    () => categories?.find((c) => c.category === selectedCategory) ?? null,
    [categories, selectedCategory]
  );

  const selectedIssueObj = useMemo(
    () =>
      selectedCategoryObj?.issue_types.find((it) => it.issue_type === selectedIssueType) ?? null,
    [selectedCategoryObj, selectedIssueType]
  );

  const filteredContests = useMemo(() => {
    const list = contests ?? [];
    const q = contestQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((c) => c.title.toLowerCase().includes(q));
  }, [contests, contestQuery]);

  const selectedContestObj = useMemo(() => {
    if (!selectedContestKey || !contests) return null;
    return contests.find((c) => `${c.contest_type}:${c.hash}` === selectedContestKey) ?? null;
  }, [contests, selectedContestKey]);

  const selectedReasonLabel = useMemo(() => {
    if (reasonType === '') return '';
    return STUDENT_REASON_OPTIONS.find((r) => r.value === reasonType)?.label ?? '';
  }, [reasonType]);

  const selectedCourseNames = useMemo(() => {
    if (allCourses) return 'All courses in above duration';
    const source = learningCourses ?? [];
    const names = selectedCourseHashes.map((h) => {
      const match = source.find((c) => c.hash === h);
      return match?.short_display_name || match?.title || h;
    });
    return names.length > 0 ? names.join(', ') : '—';
  }, [allCourses, learningCourses, selectedCourseHashes]);

  const validateCurrentForm = useCallback((): string | null => {
    if (!activeCreateType) return 'Select a request type.';
    if (uploadingCount > 0) return 'Please wait for file uploads to finish.';

    if (activeCreateType === REQUEST_TYPE.ATTENDANCE_WAIVER) {
      const startMs = formatDateInputToMs(startDate);
      const endMs = formatDateInputToMs(endDate);
      if (startMs === null) return 'Start date is required.';
      if (endMs === null) return 'End date is required.';
      if (endMs < startMs) return 'End date must be on or after start date.';
      if (!allCourses && selectedCourseHashes.length === 0) {
        return 'Select at least one course or choose all courses.';
      }
      if (reasonType === '') return 'Please select a reason.';
      if (!reasonText.trim()) return 'Please describe your request.';
      if (uploadedFiles.length === 0) {
        return 'Please attach at least one supporting PDF document.';
      }
      return null;
    }

    if (activeCreateType === REQUEST_TYPE.CONTEST_WAIVER) {
      if (!selectedContestObj) return 'Please select the contest you missed.';
      if (reasonType === '') return 'Please select a reason.';
      if (!reasonText.trim()) return 'Please describe why you missed the contest.';
      if (uploadedFiles.length === 0) {
        return 'Please attach at least one supporting PDF document.';
      }
      return null;
    }

    if (!selectedCategoryObj) return 'Please select a category.';
    if (!selectedIssueObj) return 'Please select an issue type.';
    if (!reasonText.trim()) return 'Please describe your request.';
    return null;
  }, [
    activeCreateType,
    uploadingCount,
    startDate,
    endDate,
    allCourses,
    selectedCourseHashes,
    reasonType,
    reasonText,
    uploadedFiles,
    selectedContestObj,
    selectedCategoryObj,
    selectedIssueObj,
  ]);

  const isFormComplete = useMemo(() => validateCurrentForm() === null, [validateCurrentForm]);

  const executeSubmitRequest = useCallback(async () => {
    if (!activeBatch || !activeCreateType || submitting) return;
    const validationErr = validateCurrentForm();
    if (validationErr) {
      setFormError(validationErr);
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      let createdHash = '';
      if (activeCreateType === REQUEST_TYPE.ATTENDANCE_WAIVER) {
        createdHash = await createUserRequest(session.access_token, {
          course_hash: activeBatch.hash,
          request_type: 1,
          reason_type: Number(reasonType),
          reason_text: reasonText.trim(),
          upload_hashes: uploadedFiles.map((f) => f.hash),
          user_requested_start_date: formatDateInputToMs(startDate),
          user_requested_end_date: formatDateInputToMs(endDate),
          is_for_all_learning_courses: allCourses,
          learning_course_hashes: allCourses ? [] : selectedCourseHashes,
        });
      } else if (activeCreateType === REQUEST_TYPE.CONTEST_WAIVER && selectedContestObj) {
        createdHash = await createUserRequest(session.access_token, {
          course_hash: activeBatch.hash,
          request_type: 2,
          reason_type: Number(reasonType),
          reason_text: reasonText.trim(),
          upload_hashes: uploadedFiles.map((f) => f.hash),
          contests: [
            {
              contest_type: selectedContestObj.contest_type,
              hash: selectedContestObj.hash,
            },
          ],
        });
      } else if (activeCreateType === REQUEST_TYPE.SUPPORT_TICKET && selectedIssueObj) {
        createdHash = await createUserRequest(session.access_token, {
          course_hash: activeBatch.hash,
          request_type: 4,
          issue_type: selectedIssueObj.issue_type,
          reason_text: reasonText.trim(),
          upload_hashes: uploadedFiles.map((f) => f.hash),
        });
      }

      setSubmittedHash(createdHash);
      setCreateStep('success');
      loadRequests();
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      setFormError(formatDisplayError(err));
      if (createStep === 'review') {
        setCreateStep('form');
      }
    } finally {
      setSubmitting(false);
    }
  }, [
    activeBatch,
    activeCreateType,
    submitting,
    validateCurrentForm,
    session.access_token,
    reasonType,
    reasonText,
    uploadedFiles,
    startDate,
    endDate,
    allCourses,
    selectedCourseHashes,
    selectedContestObj,
    selectedIssueObj,
    loadRequests,
    onSessionExpired,
    createStep,
  ]);

  const handlePrimaryFormAction = useCallback(() => {
    const validationErr = validateCurrentForm();
    if (validationErr) {
      setFormError(validationErr);
      return;
    }
    setFormError(null);
    if (activeCreateType === REQUEST_TYPE.SUPPORT_TICKET) {
      executeSubmitRequest();
    } else {
      setCreateStep('review');
    }
  }, [validateCurrentForm, activeCreateType, executeSubmitRequest]);

  const filteredRequests = useMemo(() => {
    const list = requests ?? [];
    if (statusFilter === 'all') return list;
    const def = STATUS_FILTERS.find((f) => f.key === statusFilter);
    if (!def || def.codes.length === 0) return list;
    const codes: readonly number[] = def.codes;
    return list.filter((r) => codes.includes(r.user_request_status));
  }, [requests, statusFilter]);

  const timelineItems = useMemo(() => {
    if (!detail) return [];
    const statusItems = detail.activity_log.map((item, idx) => ({
      kind: 'status' as const,
      id: `status-${idx}-${item.label}`,
      timestamp: item.timestamp,
      sortMs: toTimestampMs(item.timestamp),
      label: item.label,
      text: '',
      uploads: [] as SupportRequestUpload[],
    }));

    if (
      statusItems.length === 0 &&
      detail.request_type !== REQUEST_TYPE.SUPPORT_TICKET &&
      detail.created_at
    ) {
      statusItems.push({
        kind: 'status',
        id: 'status-submitted',
        timestamp: detail.created_at,
        sortMs: detail.created_at,
        label:
          detail.request_type === REQUEST_TYPE.CONTEST_WAIVER
            ? 'Missed Contest Request Submitted'
            : 'Waiver Request Submitted',
        text: '',
        uploads: [],
      });
    }

    const commentItems = detail.comments.map((c) => ({
      kind: 'comment' as const,
      id: `comment-${c.id}`,
      timestamp: c.created_at,
      sortMs: toTimestampMs(c.created_at),
      label: c.author_name,
      text: c.comment,
      uploads: c.uploads,
    }));

    return [...statusItems, ...commentItems].sort((a, b) => b.sortMs - a.sortMs);
  }, [detail]);

  const toggleCourseHash = useCallback((hash: string) => {
    setSelectedCourseHashes((prev) =>
      prev.includes(hash) ? prev.filter((h) => h !== hash) : [...prev, hash]
    );
  }, []);

  const currentCourseName = useCallback(
    (courseHash: string) => {
      const fromDetail = detail?.learning_courses.find((c) => c.hash === courseHash);
      if (fromDetail) return fromDetail.short_display_name || fromDetail.title;
      const fromBatch = activeBatch?.subjects.find((s) => s.hash === courseHash);
      return fromBatch?.name || courseHash;
    },
    [detail, activeBatch]
  );

  const myUsername = useMemo(() => {
    return (session.email?.split('@')[0] || '').toLowerCase();
  }, [session.email]);

  const uploadLimitBytes =
    activeCreateType === REQUEST_TYPE.SUPPORT_TICKET ? SUPPORT_MAX_BYTES : WAIVER_MAX_BYTES;
  const uploadLimitLabel =
    activeCreateType === REQUEST_TYPE.SUPPORT_TICKET
      ? 'PDF · Max 20 MB total (optional)'
      : 'PDF · Max 10 MB per file (required)';

  const isTauri =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__);

  return (
    <motion.div
      key="campus-support"
      className="home-view-stack sr-root"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={FLUID_SPRING}
    >
      <header className="academics-header sr-header">
        <div className="sr-header-copy">
          <span className="home-kicker">CAMPUS / HELP</span>
          <h1 className="home-greeting">Support &amp; Requests</h1>
          <p className="home-meta">
            Manage and track all your submitted requests, waivers, and concerns.
          </p>
        </div>

        <div className="sr-header-actions">
          <button
            type="button"
            className="omen-refresh-btn pressable"
            aria-label="Refresh requests"
            title="Refresh requests"
            disabled={loading || !activeBatch}
            onClick={loadRequests}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="sr-primary-btn pressable"
            disabled={!activeBatch}
            onClick={openCreateModal}
          >
            <Plus size={15} />
            <span>Raise a request</span>
          </button>
        </div>
      </header>

      <div className="detail-toolbar">
        <div className="detail-pills">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`detail-pill${statusFilter === f.key ? ' is-active' : ''}`}
              onClick={() => setStatusFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <span className="detail-count">
          {filteredRequests.length} {filteredRequests.length === 1 ? 'request' : 'requests'}
        </span>
      </div>

      {error && <ErrorBanner message={error} retrying={loading} onRetry={loadRequests} />}

      <div className="detail-table sr-table">
        <div className="detail-table-head sr-cols">
          <span>REQUEST TYPE</span>
          <span>SUBMITTED</span>
          <span>DURATION</span>
          <span>STATUS</span>
          <span />
        </div>

        {loading && !requests ? (
          <div className="detail-empty sr-loading-inline">
            <Loader2 size={15} className="spin" />
            <span>Loading requests…</span>
          </div>
        ) : filteredRequests.length === 0 ? (
          <div className="sr-empty-state">
            <p className="sr-empty-title">
              {requests && requests.length > 0
                ? 'No requests match the selected filter.'
                : 'No requests raised yet'}
            </p>
            <p className="sr-empty-desc">
              {requests && requests.length > 0
                ? 'Switch status filters to view other submitted requests.'
                : 'Raise an attendance waiver, missed contest request, or campus concern right here.'}
            </p>
            {(!requests || requests.length === 0) && (
              <button
                type="button"
                className="sr-secondary-btn pressable"
                disabled={!activeBatch}
                onClick={openCreateModal}
              >
                <Plus size={14} />
                <span>Raise a request</span>
              </button>
            )}
          </div>
        ) : (
          filteredRequests.map((req) => {
            const Icon = getRequestTypeIcon(req.request_type);
            const status = getStatusMeta(req.user_request_status);
            const creatorName = formatPersonName(req.created_by);
            const showRequestedBy =
              Boolean(creatorName) &&
              Boolean(req.created_by?.username) &&
              Boolean(myUsername) &&
              req.created_by?.username?.toLowerCase() !== myUsername;

            return (
              <button
                key={req.hash}
                type="button"
                className="detail-table-row detail-row-btn sr-cols"
                onClick={() => openDetail(req.hash)}
              >
                <div className="sr-type-cell">
                  <span className={`sr-type-icon is-t${req.request_type}`} aria-hidden="true">
                    <Icon size={15} />
                  </span>
                  <div className="detail-cell-main">
                    <span className="detail-row-title">{getRequestTypeLabel(req)}</span>
                    {(req.reason_type_display || showRequestedBy) && (
                      <span className="detail-row-sub">
                        {req.reason_type_display || ''}
                        {req.reason_type_display && showRequestedBy ? ' · ' : ''}
                        {showRequestedBy ? `Requested by ${creatorName}` : ''}
                      </span>
                    )}
                  </div>
                </div>
                <span className="detail-cell-muted">
                  {formatShortSubmittedDate(req.created_at)}
                </span>
                <span className="detail-cell-muted">
                  {formatDurationDays(
                    req.user_requested_start_date,
                    req.user_requested_end_date
                  )}
                </span>
                <span className={`sr-status-pill is-${status.tone}`}>{status.label}</span>
                <span className="sr-view-cell">
                  <ChevronRight size={15} />
                </span>
              </button>
            );
          })
        )}
      </div>

      {typeof document !== 'undefined' &&
        createPortal(
          <>
            {/* Request Detail Overlay */}
            <AnimatePresence>
              {selectedRequestHash && (
                <motion.div
                  key="sr-detail-overlay"
                  className="predict-overlay sr-overlay"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Request details"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  transition={FLUID_SPRING}
                >
                  <div
                    className={`predict-topbar${isTauri ? ' is-tauri' : ''}`}
                    data-tauri-drag-region
                  >
                    <div className="predict-topbar-left">
                      <button
                        type="button"
                        className="predict-back-btn pressable"
                        onClick={closeDetail}
                      >
                        <ArrowLeft size={14} />
                        <span>Back to Support &amp; Requests</span>
                      </button>
                      <span className="predict-topbar-divider" aria-hidden="true" />
                      <span className="predict-topbar-title">Request Details</span>
                    </div>

                    <div className="predict-topbar-right">
                      <button
                        type="button"
                        className="predict-close-btn pressable"
                        aria-label="Refresh request details"
                        disabled={detailLoading}
                        onClick={() => loadDetail(selectedRequestHash)}
                      >
                        <RefreshCw size={14} className={detailLoading ? 'spin' : ''} />
                      </button>
                      <button
                        type="button"
                        className="predict-close-btn pressable"
                        aria-label="Close request details"
                        onClick={closeDetail}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>

            <div className="predict-scroll sr-scroll">
              <div className="sr-modal-container">
                {detailError && (
                  <ErrorBanner
                    message={detailError}
                    retrying={detailLoading}
                    onRetry={() => loadDetail(selectedRequestHash)}
                  />
                )}

                {detailLoading && !detail ? (
                  <div className="sr-loading-card">
                    <Loader2 size={17} className="spin" />
                    <span>Loading request details…</span>
                  </div>
                ) : (
                  detail && (
                    <>
                      <section className="sr-card sr-detail-hero">
                        <div className="sr-detail-hero-top">
                          <span className="aq-kicker">
                            {formatShortSubmittedDate(detail.created_at).toUpperCase()}
                          </span>
                          <span
                            className={`sr-status-pill is-${getStatusMeta(detail.user_request_status).tone}`}
                          >
                            {getStatusMeta(detail.user_request_status).label}
                          </span>
                        </div>
                        <h2 className="aq-title">{getRequestDetailHeading(detail)}</h2>
                        {detail.user_request_status_display &&
                          detail.user_request_status_display !==
                            getStatusMeta(detail.user_request_status).label && (
                            <p className="sr-sub-status">
                              Current stage: {detail.user_request_status_display}
                            </p>
                          )}
                      </section>

                      {/* Decision Panel */}
                      {[3, 4, 7, 8].includes(detail.user_request_status) && (
                        <section
                          className={`sr-card sr-decision-card is-${getStatusMeta(detail.user_request_status).tone}`}
                        >
                          <div className="sr-decision-head">
                            <span className="aq-detail-label">Decision</span>
                            {detail.resolved_at && (
                              <span className="sr-muted-sm">
                                {formatFullDate(detail.resolved_at)}
                              </span>
                            )}
                          </div>
                          {detail.request_type === REQUEST_TYPE.ATTENDANCE_WAIVER &&
                            (detail.approved_start_date || detail.user_requested_start_date) && (
                              <div className="sr-meta-row">
                                <span className="sr-meta-label">
                                  {detail.user_request_status === 4
                                    ? 'Requested duration'
                                    : 'Approved duration'}
                                </span>
                                <span className="sr-meta-value">
                                  {detail.user_request_status === 4
                                    ? formatDateRange(
                                        detail.user_requested_start_date,
                                        detail.user_requested_end_date
                                      )
                                    : formatDateRange(
                                        detail.approved_start_date ??
                                          detail.user_requested_start_date,
                                        detail.approved_end_date ?? detail.user_requested_end_date
                                      )}
                                </span>
                              </div>
                            )}
                          {detail.approver_reason_type_display && (
                            <div className="sr-meta-row">
                              <span className="sr-meta-label">Reason</span>
                              <span className="sr-meta-value">
                                {detail.approver_reason_type_display}
                              </span>
                            </div>
                          )}
                          {detail.approver_note && (
                            <div className="sr-meta-block">
                              <span className="sr-meta-label">Approver note</span>
                              <SafeRichText html={detail.approver_note} />
                            </div>
                          )}
                          {detail.user_request_status === 8 &&
                            detail.baseline_changes.length > 0 && (
                              <div className="sr-meta-block">
                                <span className="sr-meta-label">Revised attendance</span>
                                <div className="sr-baseline-list">
                                  {detail.baseline_changes.map((bc) => (
                                    <div key={bc.course_hash} className="sr-baseline-chip">
                                      <span>{currentCourseName(bc.course_hash)}</span>
                                      <strong>
                                        {bc.previous_percentage !== null &&
                                        bc.previous_percentage !== undefined
                                          ? `${bc.previous_percentage}% → `
                                          : ''}
                                        {bc.new_percentage ?? '—'}%
                                      </strong>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                        </section>
                      )}

                      {/* Structured details */}
                      <section className="sr-card sr-detail-grid">
                        {detail.request_type === REQUEST_TYPE.ATTENDANCE_WAIVER && (
                          <>
                            <div className="sr-meta-row">
                              <span className="sr-meta-label">Duration</span>
                              <span className="sr-meta-value">
                                {formatDateRange(
                                  detail.user_requested_start_date,
                                  detail.user_requested_end_date
                                )}{' '}
                                ({formatDurationDays(
                                  detail.user_requested_start_date,
                                  detail.user_requested_end_date
                                )})
                              </span>
                            </div>
                            <div className="sr-meta-row">
                              <span className="sr-meta-label">Reason</span>
                              <span className="sr-meta-value">
                                {detail.reason_type_display || '—'}
                              </span>
                            </div>
                            <div className="sr-meta-block">
                              <span className="sr-meta-label">Courses you need waiver in</span>
                              {detail.learning_courses.length > 0 ? (
                                <div className="sr-chip-wrap">
                                  {detail.learning_courses.map((c) => (
                                    <span key={c.hash} className="aq-topic-chip">
                                      {c.short_display_name || c.title}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="sr-meta-value">
                                  {detail.is_for_all_learning_courses
                                    ? 'All courses in above duration'
                                    : '—'}
                                </span>
                              )}
                            </div>
                          </>
                        )}

                        {detail.request_type === REQUEST_TYPE.CONTEST_WAIVER && (
                          <>
                            <div className="sr-meta-block">
                              <span className="sr-meta-label">Missed contest</span>
                              <div className="sr-chip-wrap">
                                {detail.contests.map((c) => (
                                  <span key={`${c.contest_type}-${c.hash}`} className="aq-topic-chip">
                                    {c.title}
                                    {c.start_timestamp
                                      ? ` · ${formatContestOptionDate(c.start_timestamp)}`
                                      : ''}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <div className="sr-meta-row">
                              <span className="sr-meta-label">Reason</span>
                              <span className="sr-meta-value">
                                {detail.reason_type_display || '—'}
                              </span>
                            </div>
                          </>
                        )}

                        {detail.request_type === REQUEST_TYPE.SUPPORT_TICKET &&
                          detail.user_request_support_ticket && (
                            <>
                              <div className="sr-meta-row">
                                <span className="sr-meta-label">Category</span>
                                <span className="sr-meta-value">
                                  {detail.user_request_support_ticket.category_label || '—'}
                                </span>
                              </div>
                              <div className="sr-meta-row">
                                <span className="sr-meta-label">Issue type</span>
                                <span className="sr-meta-value">
                                  {detail.user_request_support_ticket.issue_type_label ||
                                    detail.user_request_support_ticket.issue_type ||
                                    '—'}
                                </span>
                              </div>
                            </>
                          )}

                        {detail.reason_text && (
                          <div className="sr-meta-block sr-description-block">
                            <span className="sr-meta-label">Describe your request</span>
                            <SafeRichText html={detail.reason_text} />
                          </div>
                        )}

                        {detail.user_uploads.length > 0 && (
                          <div className="sr-meta-block">
                            <span className="sr-meta-label">Supporting document</span>
                            <div className="sr-attachment-list">
                              {detail.user_uploads.map((up, idx) => {
                                const url = up.url ?? '';
                                const isDl = Boolean(url && downloadingUrls[url]);
                                const isSaved = Boolean(url && downloadedUrls[url]);
                                return (
                                  <button
                                    key={up.hash || `${url}-${idx}`}
                                    type="button"
                                    className="lecture-asset-row pressable"
                                    disabled={isDl}
                                    onClick={() => handleDownloadUpload(up)}
                                  >
                                    <div className="lecture-asset-info">
                                      <FileText size={15} className="lecture-asset-icon" />
                                      <div className="lecture-asset-copy">
                                        <span className="lecture-asset-name">
                                          {up.name || 'Supporting document.pdf'}
                                        </span>
                                        <span className="lecture-asset-size">
                                          {isDl
                                            ? 'Downloading…'
                                            : isSaved
                                              ? 'Saved to Downloads · Click to reveal'
                                              : up.created_at
                                                ? `Uploaded ${formatFullDate(up.created_at)}`
                                                : 'Download PDF'}
                                        </span>
                                      </div>
                                    </div>
                                    {isDl ? (
                                      <Loader2 size={15} className="spin lecture-asset-dl" />
                                    ) : isSaved ? (
                                      <Check size={15} className="lecture-asset-dl is-saved" />
                                    ) : (
                                      <Download size={15} className="lecture-asset-dl" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                            {downloadError && (
                              <span className="sr-inline-error">{downloadError}</span>
                            )}
                          </div>
                        )}
                      </section>

                      {/* Activity Log & Comments */}
                      <section className="sr-card sr-timeline-card">
                        <div className="sr-section-head">
                          <span className="aq-detail-label">Activity Log &amp; Comments</span>
                        </div>

                        {timelineItems.length > 0 && (
                          <div className="sr-timeline">
                            {timelineItems.map((item) => (
                              <div
                                key={item.id}
                                className={`sr-timeline-item is-${item.kind}`}
                              >
                                <span className="sr-timeline-dot" aria-hidden="true" />
                                <div className="sr-timeline-body">
                                  <div className="sr-timeline-head">
                                    <span className="sr-timeline-label">{item.label}</span>
                                    {item.timestamp && (
                                      <span className="sr-muted-sm">
                                        {formatDateTime(item.timestamp)}
                                      </span>
                                    )}
                                  </div>
                                  {item.text && <SafeRichText html={item.text} />}
                                  {item.uploads.length > 0 && (
                                    <div className="sr-attachment-list sr-attachment-compact">
                                      {item.uploads.map((up, i) => (
                                        <button
                                          key={up.hash || `${i}`}
                                          type="button"
                                          className="sr-mini-file pressable"
                                          onClick={() => handleDownloadUpload(up)}
                                        >
                                          <FileText size={12} />
                                          <span>{up.name || 'Attachment.pdf'}</span>
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="sr-comment-composer">
                          <textarea
                            className="sr-textarea"
                            rows={3}
                            placeholder="Add any comment…"
                            value={commentText}
                            onChange={(e) => setCommentText(e.target.value)}
                          />

                          {commentUploads.length > 0 && (
                            <div className="sr-chip-wrap">
                              {commentUploads.map((f) => (
                                <span key={f.hash} className="sr-file-chip">
                                  <FileText size={12} />
                                  <span>{f.name}</span>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${f.name}`}
                                    onClick={() =>
                                      setCommentUploads((prev) =>
                                        prev.filter((item) => item.hash !== f.hash)
                                      )
                                    }
                                  >
                                    <X size={11} />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}

                          {commentError && <span className="sr-inline-error">{commentError}</span>}

                          <div className="sr-composer-actions">
                            <input
                              ref={commentFileInputRef}
                              type="file"
                              accept=".pdf,application/pdf"
                              multiple
                              hidden
                              onChange={(e) => {
                                handleUploadAttachment(e.target.files, {
                                  maxPerFile: WAIVER_MAX_BYTES,
                                  existingFiles: commentUploads,
                                  setFiles: setCommentUploads,
                                  setCount: setCommentUploadingCount,
                                  setErr: setCommentError,
                                });
                                e.target.value = '';
                              }}
                            />
                            <button
                              type="button"
                              className="sr-secondary-btn pressable"
                              disabled={commentUploadingCount > 0 || commentSubmitting}
                              onClick={() => commentFileInputRef.current?.click()}
                            >
                              {commentUploadingCount > 0 ? (
                                <Loader2 size={13} className="spin" />
                              ) : (
                                <Paperclip size={13} />
                              )}
                              <span>
                                {commentUploadingCount > 0
                                  ? `Uploading ${commentUploadingCount}…`
                                  : 'Attach PDF'}
                              </span>
                            </button>

                            <button
                              type="button"
                              className="sr-primary-btn pressable"
                              disabled={
                                commentSubmitting ||
                                commentUploadingCount > 0 ||
                                (!commentText.trim() && commentUploads.length === 0)
                              }
                              onClick={handlePostComment}
                            >
                              {commentSubmitting ? (
                                <Loader2 size={13} className="spin" />
                              ) : (
                                <Send size={13} />
                              )}
                              <span>Comment</span>
                            </button>
                          </div>
                        </div>
                      </section>
                    </>
                  )
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Raise a Request Flow Overlay */}
      <AnimatePresence>
        {createOpen && (
          <motion.div
            key="sr-create-overlay"
            className="predict-overlay sr-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Raise a request"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={FLUID_SPRING}
          >
            <div
              className={`predict-topbar${isTauri ? ' is-tauri' : ''}`}
              data-tauri-drag-region
            >
              <div className="predict-topbar-left">
                <button
                  type="button"
                  className="predict-back-btn pressable"
                  disabled={submitting}
                  onClick={() => {
                    if (createStep === 'form') {
                      setCreateStep('pick_type');
                      setFormError(null);
                    } else if (createStep === 'review') {
                      setCreateStep('form');
                    } else {
                      closeCreateModal();
                    }
                  }}
                >
                  <ArrowLeft size={14} />
                  <span>
                    {createStep === 'form'
                      ? 'Request type'
                      : createStep === 'review'
                        ? 'Edit request'
                        : 'Back to Support & Requests'}
                  </span>
                </button>
                <span className="predict-topbar-divider" aria-hidden="true" />
                <span className="predict-topbar-title">Raise a request</span>
              </div>

              <div className="predict-topbar-right">
                <button
                  type="button"
                  className="predict-close-btn pressable"
                  aria-label="Close raise request dialog"
                  disabled={submitting}
                  onClick={closeCreateModal}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="predict-scroll sr-scroll">
              <div className="sr-modal-container">
                <AnimatePresence mode="wait" initial={false}>
                  {createStep === 'pick_type' && (
                    <motion.div
                      key="step-pick-type"
                      className="sr-step-stack"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={TACTILE_SPRING}
                    >
                      <div className="sr-step-head">
                        <span className="aq-kicker">NEW REQUEST</span>
                        <h2 className="aq-title">What kind of request do you want to raise?</h2>
                        <p className="aq-syllabus">
                          Separate requests are required for attendance and contests, even for the
                          same date.
                        </p>
                      </div>

                      <div className="sr-type-grid" role="radiogroup" aria-label="Request type">
                        {[
                          {
                            value: REQUEST_TYPE.ATTENDANCE_WAIVER as CreateRequestType,
                            title: 'Attendance waiver',
                            desc: 'Manage your attendance waiver requests and track their status.',
                            Icon: CalendarIcon,
                            tone: 'is-t1',
                          },
                          {
                            value: REQUEST_TYPE.CONTEST_WAIVER as CreateRequestType,
                            title: 'Missed Contest Request',
                            desc: 'Manage your contest absence requests and track their status.',
                            Icon: Trophy,
                            tone: 'is-t2',
                          },
                          {
                            value: REQUEST_TYPE.SUPPORT_TICKET as CreateRequestType,
                            title: 'Other requests',
                            desc: 'Submit requests for fees, placement, hostel, documents, and other concerns.',
                            Icon: MessageSquare,
                            tone: 'is-t4',
                          },
                        ].map((opt) => {
                          const selected = pickedType === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              className={`sr-type-card pressable${selected ? ' is-selected' : ''}`}
                              onClick={() => setPickedType(opt.value)}
                            >
                              <span className={`sr-type-card-icon ${opt.tone}`} aria-hidden="true">
                                <opt.Icon size={18} />
                              </span>
                              <div className="sr-type-card-copy">
                                <span className="sr-type-card-title">{opt.title}</span>
                                <span className="sr-type-card-desc">{opt.desc}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      <div className="sr-step-footer">
                        <button
                          type="button"
                          className="sr-primary-btn pressable"
                          disabled={!pickedType}
                          onClick={handleContinueFromTypePicker}
                        >
                          <span>Continue</span>
                          <ChevronRight size={15} />
                        </button>
                      </div>
                    </motion.div>
                  )}

                  {createStep === 'form' && activeCreateType !== null && (
                    <motion.div
                      key={`step-form-${activeCreateType}`}
                      className="sr-step-stack"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={TACTILE_SPRING}
                    >
                      <div className="sr-step-head">
                        <span className="aq-kicker">
                          {activeCreateType === REQUEST_TYPE.ATTENDANCE_WAIVER
                            ? 'ATTENDANCE WAIVER'
                            : activeCreateType === REQUEST_TYPE.CONTEST_WAIVER
                              ? 'MISSED CONTEST'
                              : 'SUPPORT TICKET'}
                        </span>
                        <h2 className="aq-title">
                          {activeCreateType === REQUEST_TYPE.ATTENDANCE_WAIVER
                            ? 'Raise an attendance waiver request'
                            : activeCreateType === REQUEST_TYPE.CONTEST_WAIVER
                              ? 'Raise a Missed Contest Request'
                              : 'Raise a request'}
                        </h2>
                        <p className="aq-syllabus">
                          {activeCreateType === REQUEST_TYPE.SUPPORT_TICKET
                            ? 'Our support team will look into this and follow up by email.'
                            : 'Fill in the details below to submit your request.'}
                        </p>
                      </div>

                      <div className="sr-card sr-form-card">
                        {/* Attendance Waiver specific fields */}
                        {activeCreateType === REQUEST_TYPE.ATTENDANCE_WAIVER && (
                          <>
                            <div className="sr-two-col">
                              <label className="sr-field">
                                <span className="sr-label">
                                  Start Date <em>*</em>
                                </span>
                                <input
                                  type="date"
                                  className="sr-input cal-date-input"
                                  value={startDate}
                                  onChange={(e) => {
                                    const next = e.target.value;
                                    setStartDate(next);
                                    if (endDate && next && endDate < next) {
                                      setEndDate(next);
                                    }
                                  }}
                                />
                              </label>
                              <label className="sr-field">
                                <span className="sr-label">
                                  End Date <em>*</em>
                                </span>
                                <input
                                  type="date"
                                  className="sr-input cal-date-input"
                                  min={startDate || undefined}
                                  value={endDate}
                                  onChange={(e) => setEndDate(e.target.value)}
                                />
                              </label>
                            </div>

                            <div className="sr-field">
                              <span className="sr-label">
                                Courses you need waiver in <em>*</em>
                              </span>
                              <label className="cal-checkbox-row">
                                <input
                                  type="checkbox"
                                  checked={allCourses}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setAllCourses(checked);
                                    if (checked) setSelectedCourseHashes([]);
                                  }}
                                />
                                <span>All courses in above duration</span>
                              </label>

                              {!allCourses && (
                                <div className="sr-course-picker">
                                  {coursesLoading ? (
                                    <span className="sr-muted-sm">
                                      <Loader2 size={13} className="spin" /> Loading courses…
                                    </span>
                                  ) : coursesError ? (
                                    <div className="sr-inline-retry">
                                      <span className="sr-inline-error">{coursesError}</span>
                                      <button
                                        type="button"
                                        className="sr-text-btn"
                                        onClick={loadCourses}
                                      >
                                        Retry
                                      </button>
                                    </div>
                                  ) : (learningCourses ?? []).length === 0 ? (
                                    <span className="sr-muted-sm">No courses available.</span>
                                  ) : (
                                    <div className="sr-chip-wrap">
                                      {(learningCourses ?? []).map((course) => {
                                        const picked = selectedCourseHashes.includes(course.hash);
                                        return (
                                          <button
                                            key={course.hash}
                                            type="button"
                                            aria-pressed={picked}
                                            className={`sr-select-chip pressable${picked ? ' is-selected' : ''}`}
                                            onClick={() => toggleCourseHash(course.hash)}
                                          >
                                            {picked && <Check size={12} />}
                                            <span>{course.short_display_name || course.title}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </>
                        )}

                        {/* Missed Contest specific fields */}
                        {activeCreateType === REQUEST_TYPE.CONTEST_WAIVER && (
                          <div className="sr-field">
                            <span className="sr-label">
                              Select the missed contest <em>*</em>
                            </span>
                            {contestsLoading ? (
                              <span className="sr-muted-sm">
                                <Loader2 size={13} className="spin" /> Loading contests…
                              </span>
                            ) : contestsError ? (
                              <div className="sr-inline-retry">
                                <span className="sr-inline-error">{contestsError}</span>
                                <button
                                  type="button"
                                  className="sr-text-btn"
                                  onClick={loadContests}
                                >
                                  Retry
                                </button>
                              </div>
                            ) : (contests ?? []).length === 0 ? (
                              <span className="sr-muted-sm">No missed contests found.</span>
                            ) : (
                              <>
                                <div className="sr-search-wrap">
                                  <Search size={14} className="sr-search-icon" />
                                  <input
                                    type="text"
                                    className="sr-input sr-search-input"
                                    placeholder="Search contests…"
                                    value={contestQuery}
                                    onChange={(e) => setContestQuery(e.target.value)}
                                  />
                                </div>
                                <div className="sr-contest-list" role="radiogroup">
                                  {filteredContests.map((c) => {
                                    const key = `${c.contest_type}:${c.hash}`;
                                    const active = selectedContestKey === key;
                                    return (
                                      <button
                                        key={key}
                                        type="button"
                                        role="radio"
                                        aria-checked={active}
                                        className={`sr-contest-row pressable${active ? ' is-selected' : ''}`}
                                        onClick={() => setSelectedContestKey(key)}
                                      >
                                        <div className="sr-contest-copy">
                                          <span className="sr-contest-title">{c.title}</span>
                                          <span className="sr-muted-sm">
                                            {formatContestTypeLabel(c.contest_type)}
                                            {c.start_timestamp
                                              ? ` · ${formatContestOptionDate(c.start_timestamp)}`
                                              : ''}
                                          </span>
                                        </div>
                                        {active && <Check size={15} className="sr-check-accent" />}
                                      </button>
                                    );
                                  })}
                                  {filteredContests.length === 0 && (
                                    <span className="sr-muted-sm">No matching contests.</span>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        )}

                        {/* Shared reason dropdown for Waivers (1 & 2) */}
                        {(activeCreateType === REQUEST_TYPE.ATTENDANCE_WAIVER ||
                          activeCreateType === REQUEST_TYPE.CONTEST_WAIVER) && (
                          <div className="sr-field">
                            <span className="sr-label">
                              Reason <em>*</em>
                            </span>
                            <div className="sr-chip-wrap" role="radiogroup" aria-label="Reason">
                              {STUDENT_REASON_OPTIONS.map((opt) => {
                                const selected = reasonType === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={selected}
                                    className={`sr-select-chip pressable${selected ? ' is-selected' : ''}`}
                                    onClick={() => setReasonType(opt.value)}
                                  >
                                    {selected && <Check size={12} />}
                                    <span>{opt.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Support Ticket specific fields */}
                        {activeCreateType === REQUEST_TYPE.SUPPORT_TICKET && (
                          <>
                            <div className="sr-field">
                              <span className="sr-label">
                                What do you need help with? <em>*</em>
                              </span>
                              {categoriesLoading ? (
                                <span className="sr-muted-sm">
                                  <Loader2 size={13} className="spin" /> Loading categories…
                                </span>
                              ) : categoriesError ? (
                                <div className="sr-inline-retry">
                                  <span className="sr-inline-error">{categoriesError}</span>
                                  <button
                                    type="button"
                                    className="sr-text-btn"
                                    onClick={loadCategories}
                                  >
                                    Retry
                                  </button>
                                </div>
                              ) : (
                                <div
                                  className="sr-category-grid"
                                  role="radiogroup"
                                  aria-label="Category"
                                >
                                  {(categories ?? []).map((cat) => {
                                    const Icon = getCategoryIcon(cat.category);
                                    const active = selectedCategory === cat.category;
                                    return (
                                      <button
                                        key={cat.category}
                                        type="button"
                                        role="radio"
                                        aria-checked={active}
                                        className={`sr-category-card pressable${active ? ' is-selected' : ''}`}
                                        onClick={() => {
                                          if (selectedCategory !== cat.category) {
                                            setSelectedCategory(cat.category);
                                            setSelectedIssueType('');
                                          }
                                        }}
                                      >
                                        <Icon size={15} />
                                        <span>{cat.category_label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            <div className="sr-field">
                              <label className="sr-label" htmlFor="sr-issue-select">
                                Tell us more <em>*</em>
                              </label>
                              <select
                                id="sr-issue-select"
                                className="sr-select"
                                disabled={!selectedCategoryObj}
                                value={selectedIssueType}
                                onChange={(e) => setSelectedIssueType(e.target.value)}
                              >
                                <option value="">
                                  {selectedCategoryObj
                                    ? 'Select your type'
                                    : 'Select a category first'}
                                </option>
                                {selectedCategoryObj?.issue_types.map((it) => (
                                  <option key={it.issue_type} value={it.issue_type}>
                                    {it.issue_type_label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </>
                        )}

                        {/* Description */}
                        <label className="sr-field">
                          <span className="sr-label">
                            {activeCreateType === REQUEST_TYPE.CONTEST_WAIVER
                              ? 'Describe your reason'
                              : 'Describe your request'}{' '}
                            <em>*</em>
                          </span>
                          <textarea
                            className="sr-textarea"
                            rows={4}
                            placeholder={
                              activeCreateType === REQUEST_TYPE.CONTEST_WAIVER
                                ? 'Please describe why you missed the contest'
                                : 'Share the details of your request and explain why it is needed.'
                            }
                            value={reasonText}
                            onChange={(e) => setReasonText(e.target.value)}
                          />
                          <span className="sr-muted-sm">
                            {activeCreateType === REQUEST_TYPE.SUPPORT_TICKET
                              ? 'Our support team will look into this'
                              : 'This information will help the approver make a decision'}
                          </span>
                        </label>

                        {/* Supporting document PDF upload */}
                        <div className="sr-field">
                          <span className="sr-label">
                            Supporting document{' '}
                            {activeCreateType !== REQUEST_TYPE.SUPPORT_TICKET && <em>*</em>}
                          </span>
                          <input
                            ref={formFileInputRef}
                            type="file"
                            accept=".pdf,application/pdf"
                            multiple
                            hidden
                            onChange={(e) => {
                              handleUploadAttachment(e.target.files, {
                                maxPerFile: uploadLimitBytes,
                                maxTotal:
                                  activeCreateType === REQUEST_TYPE.SUPPORT_TICKET
                                    ? SUPPORT_MAX_BYTES
                                    : undefined,
                                existingFiles: uploadedFiles,
                                setFiles: setUploadedFiles,
                                setCount: setUploadingCount,
                                setErr: setUploadError,
                              });
                              e.target.value = '';
                            }}
                          />
                          <button
                            type="button"
                            className="sr-dropzone pressable"
                            onClick={() => formFileInputRef.current?.click()}
                          >
                            {uploadingCount > 0 ? (
                              <Loader2 size={18} className="spin" />
                            ) : (
                              <Upload size={18} />
                            )}
                            <span className="sr-dropzone-title">
                              {uploadingCount > 0
                                ? `Uploading ${uploadingCount} file${uploadingCount > 1 ? 's' : ''}…`
                                : 'Click to attach PDF document'}
                            </span>
                            <span className="sr-muted-sm">{uploadLimitLabel}</span>
                          </button>

                          {uploadedFiles.length > 0 && (
                            <div className="sr-attachment-list">
                              {uploadedFiles.map((file) => (
                                <div key={file.hash} className="sr-uploaded-row">
                                  <div className="lecture-asset-info">
                                    <FileText size={14} className="lecture-asset-icon" />
                                    <div className="lecture-asset-copy">
                                      <span className="lecture-asset-name">{file.name}</span>
                                      <span className="lecture-asset-size">
                                        {formatFileSize(file.size_bytes)}
                                      </span>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    className="cal-delete-btn pressable"
                                    aria-label={`Remove ${file.name}`}
                                    onClick={() =>
                                      setUploadedFiles((prev) =>
                                        prev.filter((item) => item.hash !== file.hash)
                                      )
                                    }
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}

                          {uploadError && <span className="sr-inline-error">{uploadError}</span>}
                        </div>

                        {formError && <span className="sr-inline-error">{formError}</span>}
                      </div>

                      <div className="sr-step-footer">
                        <span className="sr-muted-sm">
                          {activeCreateType === REQUEST_TYPE.SUPPORT_TICKET
                            ? 'Reviewed directly by the support team.'
                            : "You'll review everything before final submission."}
                        </span>
                        <button
                          type="button"
                          className="sr-primary-btn pressable"
                          disabled={submitting || uploadingCount > 0 || !isFormComplete}
                          onClick={handlePrimaryFormAction}
                        >
                          {submitting ? (
                            <>
                              <Loader2 size={14} className="spin" />
                              <span>Submitting…</span>
                            </>
                          ) : activeCreateType === REQUEST_TYPE.ATTENDANCE_WAIVER ? (
                            <span>Review Waiver Request</span>
                          ) : activeCreateType === REQUEST_TYPE.CONTEST_WAIVER ? (
                            <span>Review Contest Request</span>
                          ) : (
                            <>
                              <Send size={13} />
                              <span>Submit Request</span>
                            </>
                          )}
                        </button>
                      </div>
                    </motion.div>
                  )}

                  {createStep === 'review' && activeCreateType !== null && (
                    <motion.div
                      key="step-review"
                      className="sr-step-stack"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={TACTILE_SPRING}
                    >
                      <div className="sr-step-head">
                        <span className="aq-kicker">REVIEW</span>
                        <h2 className="aq-title">Review and Submit your Request</h2>
                        <p className="aq-syllabus">
                          Once you submit the request you will not be able to edit it.
                        </p>
                      </div>

                      <div className="sr-card sr-detail-grid">
                        {activeCreateType === REQUEST_TYPE.ATTENDANCE_WAIVER ? (
                          <>
                            <div className="sr-meta-row">
                              <span className="sr-meta-label">Duration</span>
                              <span className="sr-meta-value">
                                {formatDateRange(
                                  formatDateInputToMs(startDate),
                                  formatDateInputToMs(endDate)
                                )}
                              </span>
                            </div>
                            <div className="sr-meta-row">
                              <span className="sr-meta-label">Courses</span>
                              <span className="sr-meta-value">{selectedCourseNames}</span>
                            </div>
                          </>
                        ) : (
                          <div className="sr-meta-row">
                            <span className="sr-meta-label">Missed contest</span>
                            <span className="sr-meta-value">
                              {selectedContestObj
                                ? `${selectedContestObj.title}${selectedContestObj.start_timestamp ? ` - ${formatContestOptionDate(selectedContestObj.start_timestamp)}` : ''}`
                                : '—'}
                            </span>
                          </div>
                        )}

                        <div className="sr-meta-row">
                          <span className="sr-meta-label">Reason</span>
                          <span className="sr-meta-value">{selectedReasonLabel || '—'}</span>
                        </div>
                        <div className="sr-meta-block">
                          <span className="sr-meta-label">
                            {activeCreateType === REQUEST_TYPE.CONTEST_WAIVER
                              ? 'Describe your reason'
                              : 'Describe your request'}
                          </span>
                          <p className="sr-plain-copy">{reasonText.trim()}</p>
                        </div>
                        <div className="sr-meta-block">
                          <span className="sr-meta-label">Supporting document</span>
                          <div className="sr-chip-wrap">
                            {uploadedFiles.map((f) => (
                              <span key={f.hash} className="aq-topic-chip">
                                {f.name}
                              </span>
                            ))}
                          </div>
                        </div>

                        {formError && <span className="sr-inline-error">{formError}</span>}
                      </div>

                      <div className="sr-step-footer">
                        <button
                          type="button"
                          className="sr-secondary-btn pressable"
                          disabled={submitting}
                          onClick={() => setCreateStep('form')}
                        >
                          Edit Request
                        </button>
                        <button
                          type="button"
                          className="sr-primary-btn pressable"
                          disabled={submitting}
                          onClick={executeSubmitRequest}
                        >
                          {submitting ? (
                            <>
                              <Loader2 size={14} className="spin" />
                              <span>Submitting…</span>
                            </>
                          ) : (
                            <>
                              <Send size={13} />
                              <span>Submit Request</span>
                            </>
                          )}
                        </button>
                      </div>
                    </motion.div>
                  )}

                  {createStep === 'success' && (
                    <motion.div
                      key="step-success"
                      className="sr-card sr-success-card"
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                      transition={TACTILE_SPRING}
                    >
                      <span className="sr-success-icon" aria-hidden="true">
                        <CheckCircle2 size={28} />
                      </span>
                      <h2 className="aq-title">Request Submitted</h2>
                      <p className="aq-syllabus">
                        {activeCreateType === REQUEST_TYPE.SUPPORT_TICKET
                          ? "Your request has reached our support team. You'll get updates by email."
                          : "Your request has been sent to your academic head. You'll receive an email once it's reviewed."}
                      </p>
                      <div className="sr-success-actions">
                        <button
                          type="button"
                          className="sr-secondary-btn pressable"
                          onClick={closeCreateModal}
                        >
                          Back to Support &amp; Requests
                        </button>
                        {submittedHash && (
                          <button
                            type="button"
                            className="sr-primary-btn pressable"
                            onClick={() => {
                              const hash = submittedHash;
                              closeCreateModal();
                              openDetail(hash);
                            }}
                          >
                            <span>View Request</span>
                            <ChevronRight size={14} />
                          </button>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
          </>,
          document.body
        )}
    </motion.div>
  );
}
