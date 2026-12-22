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
