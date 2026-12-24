use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthSession {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub uid: Option<String>,
    pub name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub avatar: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubjectStub {
    pub hash: String,
    pub name: String,
    #[serde(rename = "fullName")]
    pub full_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DegreeBatch {
    pub hash: String,
    pub label: String,
    #[serde(rename = "fullLabel")]
    pub full_label: String,
    #[serde(rename = "isActive")]
    pub is_active: bool,
    #[serde(rename = "isOngoing")]
    pub is_ongoing: bool,
    pub subjects: Vec<SubjectStub>,
}

#[derive(Debug, Deserialize)]
pub struct NewtonLoginResponse {
    pub access_token: Option<String>,
    pub refresh_token: Option<String>,
    pub name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub error_code: Option<String>,
    pub message: Option<String>,
    pub detail: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct NewtonMessageResponse {
    pub success_code: Option<String>,
    pub error_code: Option<String>,
    pub message: Option<String>,
    pub detail: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct NewtonMeResponse {
    pub uid: Option<serde_json::Value>,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub username: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub avatar: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AcademicMetric {
    pub completed: u64,
    pub total: u64,
    pub pct: f64,
    pub pending: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchPerformanceMetrics {
    #[serde(rename = "totalLectures")]
    pub total_lectures: u64,
    #[serde(rename = "totalLecturesAttended")]
    pub total_lectures_attended: u64,
    pub assignments: AcademicMetric,
    pub quizzes: AcademicMetric,
    pub contests: AcademicMetric,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CourseRef {
    pub hash: String,
    pub title: String,
    pub short_display_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LectureAssetUpload {
    pub hash: Option<String>,
    pub url: Option<String>,
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LectureAsset {
    pub hash: String,
    pub asset_type: Option<i64>,
    pub user_upload: Option<LectureAssetUpload>,
    pub link_url: Option<String>,
    pub file_size_in_bytes: Option<u64>,
    pub label: Option<String>,
    pub order: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LectureVideoRecording {
    pub hash: String,
    #[serde(default)]
    pub m3u8_url: Option<String>,
    #[serde(default)]
    pub override_recording_m3u8_url: Option<String>,
    #[serde(default)]
    pub override_recording_url: Option<String>,
    #[serde(default)]
    pub recording: Option<String>,
    #[serde(default)]
    pub youtube_video_id: Option<String>,
    #[serde(default)]
    pub thumbnail: Option<String>,
    #[serde(default)]
    pub video_recording_duration: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LectureItem {
    pub hash: String,
    pub course: CourseRef,
    pub title: String,
    pub start_timestamp: String,
    pub end_timestamp: String,
    pub attended: bool,
    pub attendance_waived: bool,
    #[serde(default)]
    pub total_recording_duration: Option<serde_json::Value>,
    #[serde(default)]
    pub lecture_assets: Vec<LectureAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssignmentQuestion {
    pub hash: String,
    pub question_title: String,
    pub difficulty_type: Option<i64>,
    pub attempt_status: i64,
    pub earnable_points: Option<f64>,
    pub earned_points: Option<f64>,
    pub deadline: Option<String>,
    pub topics: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssignmentItem {
    pub hash: String,
    pub title: String,
    pub course: CourseRef,
    pub assignment_questions: Vec<AssignmentQuestion>,
    pub start_timestamp: Option<serde_json::Value>,
    pub end_timestamp: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssignmentDetailQuestion {
    pub hash: String,
    pub question_title: String,
    pub question_text: Option<String>,
    pub difficulty_type: Option<i64>,
    pub question_type: Option<i64>,
    pub question_type_text: Option<String>,
    pub earnable_points: Option<f64>,
    pub earned_points: Option<f64>,
    pub max_marks: Option<f64>,
    pub earned_marks: Option<f64>,
    pub number_of_test_cases: Option<u64>,
    pub max_test_case_passed: Option<u64>,
    pub input: Option<String>,
    pub output: Option<String>,
    pub constraints: Option<String>,
    pub example: Option<String>,
    pub topics: Vec<String>,
    pub started: bool,
    pub completed: bool,
    pub all_test_case_passed: bool,
    pub hide_playground: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssignmentDetailResponse {
    pub hash: String,
    pub course_hash: String,
    pub course_name: String,
    pub title: String,
    pub syllabus: Option<String>,
    pub end_timestamp: Option<serde_json::Value>,
    pub completed: bool,
    pub total_questions: u64,
    pub completed_questions: u64,
    pub percentage_complete: f64,
    pub questions: Vec<AssignmentDetailQuestion>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResolvedPlayground {
    pub playground_hash: String,
    pub playground_type: String,
    pub url: String,
    pub question_type: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodingPlaygroundUser {
    pub username: Option<String>,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodingPlaygroundLanguage {
    pub hash: Option<String>,
    pub language_id: i64,
    pub language_text: String,
    pub function_code: String,
    pub pre_function_code: String,
    pub post_function_code: String,
    pub cpu_time_limit: Option<f64>,
    pub cpu_extra_time: Option<f64>,
    pub wall_time_limit: Option<f64>,
    pub memory_limit: Option<i64>,
    pub stack_limit: Option<i64>,
    pub max_processes_and_or_threads: Option<i64>,
    pub max_file_size: Option<i64>,
    pub number_of_runs: Option<i64>,
    pub enable_network: Option<bool>,
    pub enable_per_process_and_thread_time_limit: Option<bool>,
    pub enable_per_process_and_thread_memory_limit: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodingPlaygroundTestCase {
    pub hash: String,
    pub hidden: bool,
    pub title: Option<String>,
    pub input: Option<String>,
    pub output: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodingPlaygroundHint {
    pub hash: String,
    pub title: Option<String>,
    pub text: Option<String>,
    pub unlocked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodingPlaygroundDetail {
    pub hash: String,
    pub title: String,
    pub assignment_hash: Option<String>,
    pub assignment_title: Option<String>,
    pub course_hash: Option<String>,
    pub question_hash: Option<String>,
    pub question_title: String,
    pub question_text: Option<String>,
    pub question_thumbnail: Option<String>,
    pub input: Option<String>,
    pub output: Option<String>,
    pub example: Option<String>,
    pub constraints: Option<String>,
    pub question_type: Option<i64>,
    pub question_type_text: Option<String>,
    pub max_marks: Option<f64>,
    pub earned_points: Option<f64>,
    pub max_achievable_points: Option<f64>,
    pub source_code: String,
    pub scratchpad_content: Option<String>,
    pub standard_input: String,
    pub language_id: Option<i64>,
    pub language_text: Option<String>,
    pub last_saved_at: Option<i64>,
    pub locked: bool,
    pub is_proctored_exam: bool,
    pub has_telemetry_token: bool,
    pub completed: bool,
    pub end_timestamp: Option<serde_json::Value>,
    pub remaining_duration: Option<serde_json::Value>,
    pub can_view_solution: bool,
    pub editorial: Option<serde_json::Value>,
    pub available_hints: i64,
    pub total_hints: i64,
    pub hints: Vec<CodingPlaygroundHint>,
    pub languages: Vec<CodingPlaygroundLanguage>,
    pub test_cases: Vec<CodingPlaygroundTestCase>,
    pub user: Option<CodingPlaygroundUser>,
    pub fallback_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodeRunRequest {
    pub source_code: String,
    pub pre_function_code: Option<String>,
    pub post_function_code: Option<String>,
    pub stdin: String,
    pub language_id: i64,
    pub cpu_time_limit: Option<f64>,
    pub cpu_extra_time: Option<f64>,
    pub wall_time_limit: Option<f64>,
    pub memory_limit: Option<i64>,
    pub stack_limit: Option<i64>,
    pub max_processes_and_or_threads: Option<i64>,
    pub max_file_size: Option<i64>,
    pub number_of_runs: Option<i64>,
    pub enable_network: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodeRunResult {
    pub token: Option<String>,
    pub status_id: i64,
    pub status_description: String,
    pub stdout: Option<String>,
    pub stderr: Option<String>,
    pub compile_output: Option<String>,
    pub message: Option<String>,
    pub time: Option<String>,
    pub memory: Option<i64>,
    pub language_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodingSavePayload {
    pub playground_hash: String,
    pub source_code: String,
    pub standard_input: String,
    pub language_id: i64,
    pub scratchpad_content: Option<String>,
    pub last_saved_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodingSaveResult {
    pub last_saved_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubmissionTestCaseResult {
    pub hash: Option<String>,
    pub title: Option<String>,
    pub hidden: bool,
    pub input: Option<String>,
    pub output: Option<String>,
    pub status: i64,
    pub status_text: String,
    pub time: Option<f64>,
    pub memory: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodingLatestSubmission {
    pub has_submission: bool,
    pub is_pending: bool,
    pub hash: Option<String>,
    pub current_status: i64,
    pub wrong_submission: bool,
    pub number_of_test_cases_passing: i64,
    pub total_test_cases: i64,
    pub submission_score: Option<f64>,
    pub test_cases: Vec<SubmissionTestCaseResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodingSubmissionSummary {
    pub hash: String,
    pub all_test_cases_passing: bool,
    pub current_status: i64,
    pub wrong_submission: bool,
    pub number_of_test_cases_passing: i64,
    pub username: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodingSubmissionDetail {
    pub source_code: String,
    pub test_cases: Vec<SubmissionTestCaseResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssessmentMapping {
    pub attempt: Option<i64>,
    pub completed: bool,
    pub late_completed: Option<bool>,
    pub marks: Option<f64>,
    pub solved_question_count: Option<i64>,
    pub total_question_count: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssessmentItem {
    pub hash: String,
    pub title: String,
    pub course: CourseRef,
    pub start_timestamp: Option<String>,
    pub end_timestamp: Option<String>,
    pub course_user_assessment_mapping: Option<AssessmentMapping>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssessmentQuestionChoice {
    pub value: String,
    pub index: i64,
    pub text: Option<String>,
    pub image: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MatchColumnLeftItem {
    pub identifier: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MatchColumnRightItem {
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MatchTheColumnsData {
    pub left_items: Vec<MatchColumnLeftItem>,
    pub right_items: Vec<MatchColumnRightItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeyValueAnswerMapping {
    pub name: String,
    pub display_text: Option<String>,
    pub correct_answer: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssessmentDetailQuestion {
    pub hash: String,
    pub question_hash: Option<String>,
    pub question_type: i64,
    pub question_text: String,
    pub question_thumbnail: Option<String>,
    pub choices: Vec<AssessmentQuestionChoice>,
    pub marked_choice: Option<i64>,
    pub input_answer: Option<serde_json::Value>,
    pub input_puzzle_answer: Option<String>,
    pub marked_for_review: bool,
    pub total_marks: Option<f64>,
    pub earnable_points: Option<f64>,
    pub correct_choice: Option<i64>,
    pub correct_choice_explanation: Option<String>,
    pub correct_answer: Option<String>,
    pub match_the_columns: Option<MatchTheColumnsData>,
    pub key_value_correct_answer_mappings: Vec<KeyValueAnswerMapping>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssessmentDetailResponse {
    pub hash: String,
    pub course_hash: String,
    pub course_name: String,
    pub title: String,
    pub sub_title: Option<String>,
    pub completed: bool,
    pub is_proctored_exam: bool,
    pub requires_exam_code: bool,
    pub total_questions: u64,
    pub max_marks: Option<f64>,
    pub remaining_duration: Option<serde_json::Value>,
    pub end_timestamp: Option<serde_json::Value>,
    pub questions: Vec<AssessmentDetailQuestion>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContestItem {
    pub hash: String,
    pub course_hash: String,
    pub kind: String,
    pub title: String,
    pub course_name: String,
    pub date: Option<String>,
    pub attempted: bool,
    pub earned: f64,
    pub total: f64,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LectureSlotItem {
    pub hash: String,
    pub start_timestamp: i64,
    pub end_timestamp: i64,
    pub course_hash: String,
    pub course_name: String,
    pub additional_courses: Vec<String>,
    pub instructor: Option<String>,
    pub room: Option<String>,
    pub is_offline: bool,
    pub can_join_lecture: bool,
    pub lecture_hash: Option<String>,
    pub lecture_title: Option<String>,
    pub status: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SheetTimetableSlot {
    pub id: String,
    pub day: String,
    #[serde(rename = "dayOfWeek")]
    pub day_of_week: Option<i64>,
    #[serde(rename = "startTime")]
    pub start_time: String,
    #[serde(rename = "endTime")]
    pub end_time: String,
    pub subject: String,
    pub room: Option<String>,
    #[serde(default)]
    pub batches: Vec<String>,
    #[serde(rename = "isClass", default = "default_true")]
    pub is_class: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SheetTimetablePayload {
    pub campus: String,
    pub sem: String,
    #[serde(rename = "availableBatches", default)]
    pub available_batches: Vec<String>,
    #[serde(default)]
    pub schedule: Vec<SheetTimetableSlot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LeaderboardEntry {
    pub username: String,
    pub name: String,
    pub uid: Option<String>,
    pub avatar: Option<String>,
    pub rank: i64,
    pub current_points: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LeaderboardPage {
    pub count: i64,
    pub has_next: bool,
    pub results: Vec<LeaderboardEntry>,
    pub user_data: Option<LeaderboardEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubjectAttendanceStat {
    pub hash: String,
    pub attended: u64,
    pub held: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportRequestPerson {
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub username: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportRequestTicketInfo {
    pub category: Option<i64>,
    pub category_label: Option<String>,
    pub issue_type: Option<String>,
    pub issue_type_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportRequestSummary {
    pub hash: String,
    pub request_type: i64,
    pub request_type_display: Option<String>,
    pub user_request_status: i64,
    pub user_request_status_display: Option<String>,
    pub reason_type: Option<i64>,
    pub reason_type_display: Option<String>,
    pub user_requested_start_date: Option<i64>,
    pub user_requested_end_date: Option<i64>,
    pub created_at: Option<i64>,
    pub created_by: Option<SupportRequestPerson>,
    pub user_request_support_ticket: Option<SupportRequestTicketInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportRequestCourseRef {
    pub hash: String,
    pub title: String,
    pub short_display_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportRequestContestRef {
    pub contest_type: String,
    pub hash: String,
    pub title: String,
    pub start_timestamp: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportRequestContestSelection {
    pub contest_type: String,
    pub hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportRequestUpload {
    pub hash: Option<String>,
    pub name: Option<String>,
    pub url: Option<String>,
    pub created_at: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportRequestActivityItem {
    pub label: String,
    pub timestamp: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportRequestComment {
    pub id: String,
    pub created_at: Option<serde_json::Value>,
    pub author_name: String,
    pub comment: String,
    pub uploads: Vec<SupportRequestUpload>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportRequestBaselineChange {
    pub course_hash: String,
    pub previous_percentage: Option<f64>,
    pub new_percentage: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportRequestDetail {
    pub hash: String,
    pub request_type: i64,
    pub request_type_display: Option<String>,
    pub user_request_status: i64,
    pub user_request_status_display: Option<String>,
    pub reason_type: Option<i64>,
    pub reason_type_display: Option<String>,
    pub reason_text: Option<String>,
    pub is_for_all_learning_courses: bool,
    pub learning_courses: Vec<SupportRequestCourseRef>,
    pub contests: Vec<SupportRequestContestRef>,
    pub user_uploads: Vec<SupportRequestUpload>,
    pub activity_log: Vec<SupportRequestActivityItem>,
    pub comments: Vec<SupportRequestComment>,
    pub approver_note: Option<String>,
    pub approver_reason_type: Option<String>,
    pub approver_reason_type_display: Option<String>,
    pub user_requested_start_date: Option<i64>,
    pub user_requested_end_date: Option<i64>,
    pub approved_start_date: Option<i64>,
    pub approved_end_date: Option<i64>,
    pub created_at: Option<i64>,
    pub resolved_at: Option<i64>,
    pub created_by: Option<SupportRequestPerson>,
    pub user_request_support_ticket: Option<SupportRequestTicketInfo>,
    pub baseline_changes: Vec<SupportRequestBaselineChange>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportIssueType {
    pub issue_type: String,
    pub issue_type_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupportCategory {
    pub category: i64,
    pub category_label: String,
    pub issue_types: Vec<SupportIssueType>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UploadedSupportFile {
    pub hash: String,
    pub name: String,
    pub url: Option<String>,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateSupportRequestPayload {
    pub course_hash: String,
    pub request_type: i64,
    pub reason_type: Option<i64>,
    pub reason_text: String,
    #[serde(default)]
    pub upload_hashes: Vec<String>,
    pub user_requested_start_date: Option<i64>,
    pub user_requested_end_date: Option<i64>,
    pub is_for_all_learning_courses: Option<bool>,
    #[serde(default)]
    pub learning_course_hashes: Vec<String>,
    #[serde(default)]
    pub contests: Vec<SupportRequestContestSelection>,
    pub issue_type: Option<String>,
}
