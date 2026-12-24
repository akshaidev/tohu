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
