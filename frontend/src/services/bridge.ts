import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { AuthSession } from './session';
import type { DegreeBatch } from './semester';

export function warmRecaptchaWorker(): Promise<void> {
  return invoke<void>('warm_recaptcha');
}

export function clearNewtonSession(): Promise<void> {
  return invoke<void>('clear_newton_session');
}

export function sendPhoneOtp(phone: string): Promise<string> {
  return invoke<string>('send_phone_otp', { phone });
}

export function verifyPhoneOtp(phone: string, otp: string): Promise<AuthSession> {
  return invoke<AuthSession>('verify_phone_otp', { phone, otp });
}

export function loginWithEmail(email: string, password: string): Promise<AuthSession> {
  return invoke<AuthSession>('login_with_email', { email, password });
}

export function requestPasswordReset(email: string): Promise<string> {
  return invoke<string>('forgot_password', { email });
}

export function openNewtonSsoWindow(): Promise<void> {
  return invoke<void>('open_newton_login');
}

export function loginWithCookiesFile(filePath: string): Promise<AuthSession> {
  return invoke<AuthSession>('login_with_cookies_file', { filePath });
}

export function verifyStoredSession(
  accessToken: string,
  refreshToken?: string | null
): Promise<AuthSession> {
  return invoke<AuthSession>('verify_stored_session', {
    accessToken,
    refreshToken: refreshToken ?? null,
  });
}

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

export function fetchDegreeBatches(accessToken: string): Promise<DegreeBatch[]> {
  return invoke<DegreeBatch[]>('fetch_degree_batches', { accessToken });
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

export interface CourseRef {
  hash: string;
  title: string;
  short_display_name: string;
}

export interface LectureAsset {
  hash: string;
  asset_type?: number | null;
  user_upload?: {
    hash?: string | null;
    url?: string | null;
    name?: string | null;
  } | null;
  link_url?: string | null;
  file_size_in_bytes?: number | null;
  label?: string | null;
  order?: number | null;
}

export interface LectureVideoRecording {
  hash: string;
  m3u8_url?: string | null;
  override_recording_m3u8_url?: string | null;
  override_recording_url?: string | null;
  recording?: string | null;
  youtube_video_id?: string | null;
  thumbnail?: string | null;
  video_recording_duration?: number | string | null;
}

export type ResolvedRecordingStream =
  | {
      type: 'hls' | 'video';
      url: string;
      hash: string;
      durationMs: number | null;
      thumbnail: string | null;
    }
  | {
      type: 'youtube';
      videoId: string;
      hash: string;
      durationMs: number | null;
      thumbnail: string | null;
    };

export interface LectureItem {
  hash: string;
  course: CourseRef;
  title: string;
  start_timestamp: string;
  end_timestamp: string;
  attended: boolean;
  attendance_waived: boolean;
  total_recording_duration?: number | string | null;
  lecture_assets: LectureAsset[];
}

const recordingsCache = new Map<string, Promise<Record<string, LectureVideoRecording[]>>>();

export function fetchCourseLectureRecordings(
  accessToken: string,
  courseHash: string,
  force = false
): Promise<Record<string, LectureVideoRecording[]>> {
  const key = `${accessToken.slice(-16)}:${courseHash}`;
  if (!force) {
    const cached = recordingsCache.get(key);
    if (cached) return cached;
  }

  const request = invoke<Record<string, LectureVideoRecording[]>>(
    'fetch_course_lecture_recordings',
    {
      accessToken,
      courseHash,
    }
  ).catch((err) => {
    recordingsCache.delete(key);
    throw err;
  });

  recordingsCache.set(key, request);
  return request;
}

function parseDurationMs(value?: number | string | null): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

export function resolveRecordingStream(
  recordings?: LectureVideoRecording[] | null,
  fallbackDuration?: number | string | null
): ResolvedRecordingStream | null {
  if (!Array.isArray(recordings) || recordings.length === 0) return null;

  for (const rec of recordings) {
    const rawUrl =
      rec.override_recording_m3u8_url ||
      rec.m3u8_url ||
      rec.override_recording_url ||
      rec.recording ||
      '';
    const trimmed = rawUrl.trim();
    const durationMs =
      parseDurationMs(rec.video_recording_duration) ?? parseDurationMs(fallbackDuration);

    if (trimmed) {
      const isHls = /\.m3u8(\?|$)/i.test(trimmed);
      return {
        type: isHls ? 'hls' : 'video',
        url: trimmed,
        hash: rec.hash,
        durationMs,
        thumbnail: rec.thumbnail ?? null,
      };
    }

    if (rec.youtube_video_id) {
      return {
        type: 'youtube',
        videoId: rec.youtube_video_id,
        hash: rec.hash,
        durationMs,
        thumbnail: rec.thumbnail ?? null,
      };
    }
  }

  return null;
}

export interface AssignmentQuestion {
  hash: string;
  question_title: string;
  difficulty_type?: number | null;
  attempt_status: number;
  earnable_points?: number | null;
  earned_points?: number | null;
  deadline?: string | null;
  topics: string[];
}

export interface AssignmentItem {
  hash: string;
  title: string;
  course: CourseRef;
  assignment_questions: AssignmentQuestion[];
  start_timestamp?: string | number | null;
  end_timestamp?: string | number | null;
}

export interface AssignmentDetailQuestion {
  hash: string;
  question_title: string;
  question_text?: string | null;
  difficulty_type?: number | null;
  question_type?: number | null;
  question_type_text?: string | null;
  earnable_points?: number | null;
  earned_points?: number | null;
  max_marks?: number | null;
  earned_marks?: number | null;
  number_of_test_cases?: number | null;
  max_test_case_passed?: number | null;
  input?: string | null;
  output?: string | null;
  constraints?: string | null;
  example?: string | null;
  topics: string[];
  started: boolean;
  completed: boolean;
  all_test_case_passed: boolean;
  hide_playground: boolean;
}

export interface AssignmentDetailResponse {
  hash: string;
  course_hash: string;
  course_name: string;
  title: string;
  syllabus?: string | null;
  end_timestamp?: string | number | null;
  completed: boolean;
  total_questions: number;
  completed_questions: number;
  percentage_complete: number;
  questions: AssignmentDetailQuestion[];
}

export interface ResolvedPlayground {
  playground_hash: string;
  playground_type: string;
  url: string;
  question_type?: number | null;
}

export interface CodingPlaygroundUser {
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
}

export interface CodingPlaygroundLanguage {
  hash?: string | null;
  language_id: number;
  language_text: string;
  function_code: string;
  pre_function_code: string;
  post_function_code: string;
  cpu_time_limit?: number | null;
  cpu_extra_time?: number | null;
  wall_time_limit?: number | null;
  memory_limit?: number | null;
  stack_limit?: number | null;
  max_processes_and_or_threads?: number | null;
  max_file_size?: number | null;
  number_of_runs?: number | null;
  enable_network?: boolean | null;
  enable_per_process_and_thread_time_limit?: boolean | null;
  enable_per_process_and_thread_memory_limit?: boolean | null;
}

export interface CodingPlaygroundTestCase {
  hash: string;
  hidden: boolean;
  title?: string | null;
  input?: string | null;
  output?: string | null;
}

export interface CodingPlaygroundHint {
  hash: string;
  title?: string | null;
  text?: string | null;
  unlocked: boolean;
}

export interface CodingPlaygroundDetail {
  hash: string;
  title: string;
  assignment_hash?: string | null;
  assignment_title?: string | null;
  course_hash?: string | null;
  question_hash?: string | null;
  question_title: string;
  question_text?: string | null;
  question_thumbnail?: string | null;
  input?: string | null;
  output?: string | null;
  example?: string | null;
  constraints?: string | null;
  question_type?: number | null;
  question_type_text?: string | null;
  max_marks?: number | null;
  earned_points?: number | null;
  max_achievable_points?: number | null;
  source_code: string;
  scratchpad_content?: string | null;
  standard_input: string;
  language_id?: number | null;
  language_text?: string | null;
  last_saved_at?: number | null;
  locked: boolean;
  is_proctored_exam: boolean;
  has_telemetry_token: boolean;
  completed: boolean;
  end_timestamp?: number | string | null;
  remaining_duration?: number | string | null;
  can_view_solution: boolean;
  editorial?: Record<string, unknown> | null;
  available_hints: number;
  total_hints: number;
  hints: CodingPlaygroundHint[];
  languages: CodingPlaygroundLanguage[];
  test_cases: CodingPlaygroundTestCase[];
  user?: CodingPlaygroundUser | null;
  fallback_url: string;
}

export interface CodeRunRequest {
  source_code: string;
  pre_function_code?: string | null;
  post_function_code?: string | null;
  stdin: string;
  language_id: number;
  cpu_time_limit?: number | null;
  cpu_extra_time?: number | null;
  wall_time_limit?: number | null;
  memory_limit?: number | null;
  stack_limit?: number | null;
  max_processes_and_or_threads?: number | null;
  max_file_size?: number | null;
  number_of_runs?: number | null;
  enable_network?: boolean | null;
}

export interface CodeRunResult {
  token?: string | null;
  status_id: number;
  status_description: string;
  stdout?: string | null;
  stderr?: string | null;
  compile_output?: string | null;
  message?: string | null;
  time?: string | null;
  memory?: number | null;
  language_id?: number | null;
}

export interface CodingSavePayload {
  playground_hash: string;
  source_code: string;
  standard_input: string;
  language_id: number;
  scratchpad_content?: string | null;
  last_saved_at?: number | null;
}

export interface CodingSaveResult {
  last_saved_at?: number | null;
}

export interface SubmissionTestCaseResult {
  hash?: string | null;
  title?: string | null;
  hidden: boolean;
  input?: string | null;
  output?: string | null;
  status: number;
  status_text: string;
  time?: number | null;
  memory?: number | null;
}

export interface CodingLatestSubmission {
  has_submission: boolean;
  is_pending: boolean;
  hash?: string | null;
  current_status: number;
  wrong_submission: boolean;
  number_of_test_cases_passing: number;
  total_test_cases: number;
  submission_score?: number | null;
  test_cases: SubmissionTestCaseResult[];
}

export interface CodingSubmissionSummary {
  hash: string;
  all_test_cases_passing: boolean;
  current_status: number;
  wrong_submission: boolean;
  number_of_test_cases_passing: number;
  username?: string | null;
}

export interface CodingSubmissionDetail {
  source_code: string;
  test_cases: SubmissionTestCaseResult[];
}

export interface AssessmentItem {
  hash: string;
  title: string;
  course: CourseRef;
  start_timestamp?: string | null;
  end_timestamp?: string | null;
  course_user_assessment_mapping?: {
    attempt?: number | null;
    completed: boolean;
    late_completed?: boolean | null;
    marks?: number | null;
    solved_question_count?: number | null;
    total_question_count?: number | null;
  } | null;
}

export interface AssessmentQuestionChoice {
  value: string;
  index: number;
  text?: string | null;
  image?: string | null;
}

export interface MatchColumnLeftItem {
  identifier: string;
  text: string;
}

export interface MatchColumnRightItem {
  text: string;
}

export interface MatchTheColumnsData {
  left_items: MatchColumnLeftItem[];
  right_items: MatchColumnRightItem[];
}

export interface KeyValueAnswerMapping {
  name: string;
  display_text?: string | null;
  correct_answer?: string | null;
}

export interface AssessmentDetailQuestion {
  hash: string;
  question_hash?: string | null;
  question_type: number;
  question_text: string;
  question_thumbnail?: string | null;
  choices: AssessmentQuestionChoice[];
  marked_choice?: number | null;
  input_answer?: string | Record<string, string> | null;
  input_puzzle_answer?: string | null;
  marked_for_review: boolean;
  total_marks?: number | null;
  earnable_points?: number | null;
  correct_choice?: number | null;
  correct_choice_explanation?: string | null;
  correct_answer?: string | null;
  match_the_columns?: MatchTheColumnsData | null;
  key_value_correct_answer_mappings: KeyValueAnswerMapping[];
}

export interface AssessmentDetailResponse {
  hash: string;
  course_hash: string;
  course_name: string;
  title: string;
  sub_title?: string | null;
  completed: boolean;
  is_proctored_exam: boolean;
  requires_exam_code: boolean;
  total_questions: number;
  max_marks?: number | null;
  remaining_duration?: number | string | null;
  end_timestamp?: number | string | null;
  questions: AssessmentDetailQuestion[];
}

export interface ContestItem {
  hash: string;
  course_hash: string;
  kind: 'assignment' | 'quiz';
  title: string;
  course_name: string;
  date?: string | null;
  attempted: boolean;
  earned: number;
  total: number;
}

export function fetchAllLectures(
  accessToken: string,
  batchHash: string
): Promise<LectureItem[]> {
  return invoke<LectureItem[]>('fetch_all_lectures', { accessToken, batchHash });
}

export function fetchAssignments(
  accessToken: string,
  batchHash: string
): Promise<AssignmentItem[]> {
  return invoke<AssignmentItem[]>('fetch_assignments', { accessToken, batchHash });
}

export function fetchAssignmentDetails(
  accessToken: string,
  courseHash: string,
  assignmentHash: string
): Promise<AssignmentDetailResponse> {
  return invoke<AssignmentDetailResponse>('fetch_assignment_details', {
    accessToken,
    courseHash,
    assignmentHash,
  });
}

export function resolveAssignmentQuestionPlayground(
  accessToken: string,
  courseHash: string,
  assignmentHash: string,
  questionHash: string
): Promise<ResolvedPlayground> {
  return invoke<ResolvedPlayground>('resolve_assignment_question_playground', {
    accessToken,
    courseHash,
    assignmentHash,
    questionHash,
  });
}

export function openPlaygroundPopup(
  playgroundHash: string,
  url: string,
  title: string
): Promise<void> {
  return invoke<void>('open_playground_popup', {
    playgroundHash,
    url,
    title,
  });
}

export function fetchCodingPlayground(
  accessToken: string,
  playgroundHash: string
): Promise<CodingPlaygroundDetail> {
  return invoke<CodingPlaygroundDetail>('fetch_coding_playground', {
    accessToken,
    playgroundHash,
  });
}

export function saveCodingPlayground(
  accessToken: string,
  payload: CodingSavePayload
): Promise<CodingSaveResult> {
  return invoke<CodingSaveResult>('save_coding_playground', {
    accessToken,
    payload,
  });
}

export function runCodeJudge0(
  accessToken: string,
  request: CodeRunRequest
): Promise<CodeRunResult> {
  return invoke<CodeRunResult>('run_code_judge0', {
    accessToken,
    request,
  });
}

export function runExpectedOutput(
  accessToken: string,
  playgroundHash: string,
  stdin: string
): Promise<CodeRunResult> {
  return invoke<CodeRunResult>('run_expected_output', {
    accessToken,
    playgroundHash,
    stdin,
  });
}

export function submitCodingPlayground(
  accessToken: string,
  payload: CodingSavePayload
): Promise<CodingSaveResult> {
  return invoke<CodingSaveResult>('submit_coding_playground', {
    accessToken,
    payload,
  });
}

export function fetchLatestCodingSubmission(
  accessToken: string,
  playgroundHash: string,
  username: string
): Promise<CodingLatestSubmission> {
  return invoke<CodingLatestSubmission>('fetch_latest_coding_submission', {
    accessToken,
    playgroundHash,
    username,
  });
}

export function fetchAllCodingSubmissions(
  accessToken: string,
  playgroundHash: string
): Promise<CodingSubmissionSummary[]> {
  return invoke<CodingSubmissionSummary[]>('fetch_all_coding_submissions', {
    accessToken,
    playgroundHash,
  });
}

export function fetchCodingSubmissionDetail(
  accessToken: string,
  playgroundHash: string,
  submissionHash: string
): Promise<CodingSubmissionDetail> {
  return invoke<CodingSubmissionDetail>('fetch_coding_submission_detail', {
    accessToken,
    playgroundHash,
    submissionHash,
  });
}

export function fetchCodingSolution(
  accessToken: string,
  playgroundHash: string
): Promise<Record<string, unknown>> {
  return invoke<Record<string, unknown>>('fetch_coding_solution', {
    accessToken,
    playgroundHash,
  });
}

export function unlockCodingHint(
  accessToken: string,
  playgroundHash: string,
  hintHash: string
): Promise<Record<string, unknown>> {
  return invoke<Record<string, unknown>>('unlock_coding_hint', {
    accessToken,
    playgroundHash,
    hintHash,
  });
}

export function openAssignmentQuestionPlayground(
  accessToken: string,
  courseHash: string,
  assignmentHash: string,
  questionHash: string,
  title: string
): Promise<ResolvedPlayground> {
  return invoke<ResolvedPlayground>('open_assignment_question_playground', {
    accessToken,
    courseHash,
    assignmentHash,
    questionHash,
    title,
  });
}

export function fetchAssessments(
  accessToken: string,
  batchHash: string
): Promise<AssessmentItem[]> {
  return invoke<AssessmentItem[]>('fetch_assessments', { accessToken, batchHash });
}

export function fetchAssessmentDetails(
  accessToken: string,
  courseHash: string,
  assessmentHash: string
): Promise<AssessmentDetailResponse> {
  return invoke<AssessmentDetailResponse>('fetch_assessment_details', {
    accessToken,
    courseHash,
    assessmentHash,
  });
}

export function saveAssessmentAnswer(
  accessToken: string,
  courseHash: string,
  assessmentHash: string,
  questionHash: string,
  value: string | Record<string, string>,
  clientMarkedAt: number
): Promise<void> {
  return invoke<void>('save_assessment_answer', {
    accessToken,
    courseHash,
    assessmentHash,
    questionHash,
    value,
    clientMarkedAt,
  });
}

export function toggleAssessmentReview(
  accessToken: string,
  courseHash: string,
  assessmentHash: string,
  questionHash: string,
  markedForReview: boolean
): Promise<void> {
  return invoke<void>('toggle_assessment_review', {
    accessToken,
    courseHash,
    assessmentHash,
    questionHash,
    markedForReview,
  });
}

export function submitAssessment(
  accessToken: string,
  courseHash: string,
  assessmentHash: string
): Promise<AssessmentDetailResponse> {
  return invoke<AssessmentDetailResponse>('submit_assessment', {
    accessToken,
    courseHash,
    assessmentHash,
  });
}

export function fetchContests(
  accessToken: string,
  batchHash: string
): Promise<ContestItem[]> {
  return invoke<ContestItem[]>('fetch_contests', { accessToken, batchHash });
}

export function openAssignmentWindow(
  courseHash: string,
  assignmentHash: string,
  title: string
): Promise<void> {
  return invoke<void>('open_assignment_window', {
    courseHash,
    assignmentHash,
    title,
  });
}

export function openQuizWindow(
  courseHash: string,
  assessmentHash: string,
  title: string
): Promise<void> {
  return invoke<void>('open_quiz_window', { courseHash, assessmentHash, title });
}

export function openLectureWindow(
  courseHash: string,
  lectureHash: string,
  title: string
): Promise<void> {
  return invoke<void>('open_lecture_window', {
    courseHash,
    lectureHash,
    title,
  });
}

export function openLiveLectureWindow(
  lectureHash: string,
  title: string
): Promise<void> {
  return invoke<void>('open_live_lecture_window', {
    lectureHash,
    title,
  });
}

export function downloadLectureAsset(
  url: string,
  preferredName?: string | null
): Promise<string> {
  return invoke<string>('download_lecture_asset', {
    url,
    preferredName: preferredName ?? null,
  });
}

export function openExternalUrl(url: string): Promise<void> {
  return invoke<void>('open_external_url', { url });
}

export function revealFileInFinder(path: string): Promise<void> {
  return invoke<void>('reveal_file_in_finder', { path });
}

export interface LectureSlotItem {
  hash: string;
  start_timestamp: number;
  end_timestamp: number;
  course_hash: string;
  course_name: string;
  additional_courses: string[];
  instructor?: string | null;
  room?: string | null;
  is_offline: boolean;
  can_join_lecture: boolean;
  lecture_hash?: string | null;
  lecture_title?: string | null;
  status: number;
}

export interface SheetTimetableSlot {
  id: string;
  day: string;
  dayOfWeek?: number | null;
  startTime: string;
  endTime: string;
  subject: string;
  room?: string | null;
  batches: string[];
  isClass: boolean;
}

export interface SheetTimetablePayload {
  campus: string;
  sem: string;
  availableBatches: string[];
  schedule: SheetTimetableSlot[];
}

export function fetchLectureSlots(
  accessToken: string,
  batchHash: string,
  courseHashes: string[],
  startTimestamp: number,
  endTimestamp: number
): Promise<LectureSlotItem[]> {
  return invoke<LectureSlotItem[]>('fetch_lecture_slots', {
    accessToken,
    batchHash,
    courseHashes,
    startTimestamp,
    endTimestamp,
  });
}

export function fetchSheetTimetable(
  campus: string,
  sem: string
): Promise<SheetTimetablePayload | null> {
  return invoke<SheetTimetablePayload | null>('fetch_sheet_timetable', {
    campus,
    sem,
  });
}

export function fetchManifest(): Promise<Record<string, unknown>> {
  return invoke<Record<string, unknown>>('fetch_manifest');
}

export interface LeaderboardEntry {
  username: string;
  name: string;
  uid?: string | null;
  avatar?: string | null;
  rank: number;
  current_points: number;
}

export interface LeaderboardPage {
  count: number;
  has_next: boolean;
  results: LeaderboardEntry[];
  user_data?: LeaderboardEntry | null;
}

export function fetchNewtonLeaderboard(
  accessToken: string,
  batchHash: string,
  period: 'monthly' | 'all_time',
  startTimestamp: number | null,
  endTimestamp: number | null,
  limit = 15,
  offset = 0
): Promise<LeaderboardPage> {
  return invoke<LeaderboardPage>('fetch_newton_leaderboard', {
    accessToken,
    batchHash,
    period,
    startTimestamp,
    endTimestamp,
    limit,
    offset,
  });
}

export interface SubjectAttendanceStat {
  hash: string;
  attended: number;
  held: number;
}

export function openSupportRequestsWindow(batchHash: string): Promise<void> {
  return invoke<void>('open_support_requests_window', { batchHash });
}

export interface SupportRequestPerson {
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
}

export interface SupportRequestTicketInfo {
  category?: number | null;
  category_label?: string | null;
  issue_type?: string | null;
  issue_type_label?: string | null;
}

export interface SupportRequestSummary {
  hash: string;
  request_type: number;
  request_type_display?: string | null;
  user_request_status: number;
  user_request_status_display?: string | null;
  reason_type?: number | null;
  reason_type_display?: string | null;
  user_requested_start_date?: number | null;
  user_requested_end_date?: number | null;
  created_at?: number | null;
  created_by?: SupportRequestPerson | null;
  user_request_support_ticket?: SupportRequestTicketInfo | null;
}

export interface SupportRequestCourseRef {
  hash: string;
  title: string;
  short_display_name?: string | null;
}

export interface SupportRequestContestRef {
  contest_type: string;
  hash: string;
  title: string;
  start_timestamp?: number | null;
}

export interface SupportRequestContestSelection {
  contest_type: string;
  hash: string;
}

export interface SupportRequestUpload {
  hash?: string | null;
  name?: string | null;
  url?: string | null;
  created_at?: number | string | null;
}

export interface SupportRequestActivityItem {
  label: string;
  timestamp?: number | string | null;
}

export interface SupportRequestComment {
  id: string;
  created_at?: number | string | null;
  author_name: string;
  comment: string;
  uploads: SupportRequestUpload[];
}

export interface SupportRequestBaselineChange {
  course_hash: string;
  previous_percentage?: number | null;
  new_percentage?: number | null;
}

export interface SupportRequestDetail {
  hash: string;
  request_type: number;
  request_type_display?: string | null;
  user_request_status: number;
  user_request_status_display?: string | null;
  reason_type?: number | null;
  reason_type_display?: string | null;
  reason_text?: string | null;
  is_for_all_learning_courses: boolean;
  learning_courses: SupportRequestCourseRef[];
  contests: SupportRequestContestRef[];
  user_uploads: SupportRequestUpload[];
  activity_log: SupportRequestActivityItem[];
  comments: SupportRequestComment[];
  approver_note?: string | null;
  approver_reason_type?: string | null;
  approver_reason_type_display?: string | null;
  user_requested_start_date?: number | null;
  user_requested_end_date?: number | null;
  approved_start_date?: number | null;
  approved_end_date?: number | null;
  created_at?: number | null;
  resolved_at?: number | null;
  created_by?: SupportRequestPerson | null;
  user_request_support_ticket?: SupportRequestTicketInfo | null;
  baseline_changes: SupportRequestBaselineChange[];
}

export interface SupportIssueType {
  issue_type: string;
  issue_type_label: string;
}

export interface SupportCategory {
  category: number;
  category_label: string;
  issue_types: SupportIssueType[];
}

export interface UploadedSupportFile {
  hash: string;
  name: string;
  url?: string | null;
  size_bytes: number;
}

export interface CreateSupportRequestPayload {
  course_hash: string;
  request_type: 1 | 2 | 4;
  reason_type?: number | null;
  reason_text: string;
  upload_hashes: string[];
  user_requested_start_date?: number | null;
  user_requested_end_date?: number | null;
  is_for_all_learning_courses?: boolean | null;
  learning_course_hashes?: string[];
  contests?: SupportRequestContestSelection[];
  issue_type?: string | null;
}

export function fetchUserRequests(
  accessToken: string,
  courseHash: string
): Promise<SupportRequestSummary[]> {
  return invoke<SupportRequestSummary[]>('fetch_user_requests', {
    accessToken,
    courseHash,
  });
}

export function fetchUserRequestDetail(
  accessToken: string,
  requestHash: string
): Promise<SupportRequestDetail> {
  return invoke<SupportRequestDetail>('fetch_user_request_detail', {
    accessToken,
    requestHash,
  });
}

export function fetchLearningCourses(
  accessToken: string,
  courseHash: string
): Promise<SupportRequestCourseRef[]> {
  return invoke<SupportRequestCourseRef[]>('fetch_learning_courses', {
    accessToken,
    courseHash,
  });
}

export function fetchUserRequestContests(
  accessToken: string,
  courseHash: string
): Promise<SupportRequestContestRef[]> {
  return invoke<SupportRequestContestRef[]>('fetch_user_request_contests', {
    accessToken,
    courseHash,
  });
}

export function fetchSupportCategories(accessToken: string): Promise<SupportCategory[]> {
  return invoke<SupportCategory[]>('fetch_support_categories', { accessToken });
}

export async function uploadSupportFile(
  accessToken: string,
  file: File
): Promise<UploadedSupportFile> {
  const buffer = await file.arrayBuffer();
  return invoke<UploadedSupportFile>('upload_support_file', new Uint8Array(buffer), {
    headers: {
      'x-access-token': accessToken,
      'x-file-name': encodeURIComponent(file.name),
      'x-content-type': file.type || 'application/pdf',
    },
  });
}

export function createUserRequest(
  accessToken: string,
  payload: CreateSupportRequestPayload
): Promise<string> {
  return invoke<string>('create_user_request', {
    accessToken,
    payload,
  });
}

export function postUserRequestComment(
  accessToken: string,
  requestHash: string,
  comment: string,
  uploadHashes: string[] = []
): Promise<SupportRequestComment> {
  return invoke<SupportRequestComment>('post_user_request_comment', {
    accessToken,
    requestHash,
    comment,
    uploadHashes,
  });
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

export async function subscribeSsoEvents(
  onSuccess: (session: AuthSession) => void,
  onError: (message: string) => void
): Promise<() => void> {
  const unlistenSuccess: UnlistenFn = await listen<AuthSession>('tohu:sso-success', (event) => {
    onSuccess(event.payload);
  });
  const unlistenError: UnlistenFn = await listen<string>('tohu:sso-error', (event) => {
    onError(event.payload);
  });
  return () => {
    unlistenSuccess();
    unlistenError();
  };
}
