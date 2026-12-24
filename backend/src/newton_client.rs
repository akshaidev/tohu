use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use reqwest::header::{
    HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_DISPOSITION, CONTENT_TYPE, ORIGIN,
    REFERER, USER_AGENT as UA_HEADER,
};
use reqwest::Client;
use serde_json::json;
use url::Url;

use crate::config::{
    MANIFEST_URL, NEWTON_BASE_URL, NEWTON_CLIENT_ID, NEWTON_CLIENT_SECRET, NEWTON_LOGIN_URL,
    USER_AGENT, VOIDD_DISPATCHER_URL,
};
use crate::models::{
    AcademicMetric, AssessmentDetailQuestion, AssessmentDetailResponse, AssessmentItem,
    AssessmentQuestionChoice, AssignmentDetailQuestion, AssignmentDetailResponse, AssignmentItem,
    AuthSession, BatchPerformanceMetrics, ContestItem, DegreeBatch, KeyValueAnswerMapping,
    LeaderboardEntry, LeaderboardPage, LectureItem, LectureSlotItem, LectureVideoRecording,
    MatchColumnLeftItem, MatchColumnRightItem, MatchTheColumnsData, NewtonLoginResponse,
    NewtonMeResponse, NewtonMessageResponse, ResolvedPlayground, SheetTimetablePayload,
    SubjectAttendanceStat, SubjectStub,
};

pub struct NewtonClient {
    http: Client,
    tokens: Mutex<Option<(String, Option<String>)>>,
}

impl NewtonClient {
    pub fn new() -> Self {
        let http = Client::builder()
            .cookie_store(true)
            .build()
            .expect("failed to initialize http client");
        Self {
            http,
            tokens: Mutex::new(None),
        }
    }

    pub fn set_tokens(&self, access_token: &str, refresh_token: Option<&str>) {
        if let Ok(mut guard) = self.tokens.lock() {
            *guard = Some((
                access_token.to_string(),
                refresh_token.map(|s| s.to_string()),
            ));
        }
    }

    pub fn get_tokens(&self) -> Option<(String, Option<String>)> {
        self.tokens.lock().ok().and_then(|guard| guard.clone())
    }

    pub fn clear_tokens(&self) {
        if let Ok(mut guard) = self.tokens.lock() {
            *guard = None;
        }
    }

    fn base_headers(&self) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(UA_HEADER, HeaderValue::from_static(USER_AGENT));
        headers.insert(
            ACCEPT,
            HeaderValue::from_static("application/json, text/plain, */*"),
        );
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert("client-id", HeaderValue::from_static(NEWTON_CLIENT_ID));
        headers.insert(
            "client-secret",
            HeaderValue::from_static(NEWTON_CLIENT_SECRET),
        );
        headers.insert(ORIGIN, HeaderValue::from_static(NEWTON_BASE_URL));
        headers.insert(REFERER, HeaderValue::from_static(NEWTON_LOGIN_URL));
        headers.insert("sec-fetch-dest", HeaderValue::from_static("empty"));
        headers.insert("sec-fetch-mode", HeaderValue::from_static("cors"));
        headers.insert("sec-fetch-site", HeaderValue::from_static("same-origin"));
        headers
    }

    fn parse_semester_rank(text: &str) -> u32 {
        let bytes = text.as_bytes();
        for i in 0..bytes.len() {
            if bytes[i] == b'S' || bytes[i] == b's' {
                let mut j = i + 1;
                let mut num: u32 = 0;
                let mut found = false;
                while j < bytes.len() && bytes[j].is_ascii_digit() {
                    found = true;
                    num = num * 10 + (bytes[j] - b'0') as u32;
                    j += 1;
                }
                if found {
                    return num;
                }
            }
        }
        0
    }

    pub async fn send_otp(&self, phone: &str, recaptcha_token: &str) -> Result<String, String> {
        let payload = json!({
            "phone": phone,
            "g-recaptcha-response": recaptcha_token
        });

        let response = self
            .http
            .post(format!("{}/api/v1/user/otp/", NEWTON_BASE_URL))
            .headers(self.base_headers())
            .json(&payload)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        let status = response.status();
        let body = response
            .json::<NewtonMessageResponse>()
            .await
            .unwrap_or(NewtonMessageResponse {
                success_code: None,
                error_code: None,
                message: None,
                detail: None,
            });

        if !status.is_success() {
            let reason = body
                .message
                .or(body.detail)
                .unwrap_or_else(|| format!("Failed to send OTP (HTTP {})", status.as_u16()));
            return Err(reason);
        }

        Ok(body
            .message
            .unwrap_or_else(|| "OTP has been sent".to_string()))
    }

    pub async fn login_with_otp(&self, phone: &str, otp: &str) -> Result<AuthSession, String> {
        let payload = json!({
            "backend": "mobile",
            "utmParams": {
                "marketing_url_structure_slug": "newton-web-main-login-form-mobile"
            },
            "phone": phone,
            "otp": otp.trim(),
            "client-id": NEWTON_CLIENT_ID,
            "client-secret": NEWTON_CLIENT_SECRET
        });

        self.execute_login(payload).await
    }

    pub async fn login_with_email(
        &self,
        email: &str,
        password: &str,
    ) -> Result<AuthSession, String> {
        let payload = json!({
            "backend": "email",
            "email": email.trim(),
            "utmParams": {
                "marketing_url_structure_slug": "newton-web-main-login-form-email"
            },
            "password": password,
            "client-id": NEWTON_CLIENT_ID,
            "client-secret": NEWTON_CLIENT_SECRET
        });

        self.execute_login(payload).await
    }

    pub async fn forgot_password(&self, email: &str) -> Result<String, String> {
        let payload = json!({
            "email": email.trim(),
            "client-id": NEWTON_CLIENT_ID,
            "client-secret": NEWTON_CLIENT_SECRET
        });

        let response = self
            .http
            .post(format!("{}/api/v1/user/forgot-password/", NEWTON_BASE_URL))
            .headers(self.base_headers())
            .json(&payload)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        let status = response.status();
        let body = response
            .json::<NewtonMessageResponse>()
            .await
            .unwrap_or(NewtonMessageResponse {
                success_code: None,
                error_code: None,
                message: None,
                detail: None,
            });

        if !status.is_success() {
            let reason = body
                .message
                .or(body.detail)
                .unwrap_or_else(|| format!("Reset request failed (HTTP {})", status.as_u16()));
            return Err(reason);
        }

        Ok(body.message.unwrap_or_else(|| {
            "A mail has been sent to your email to reset password".to_string()
        }))
    }

    pub async fn hydrate_session(
        &self,
        access_token: String,
        refresh_token: Option<String>,
        fallback_name: Option<String>,
        fallback_email: Option<String>,
        fallback_phone: Option<String>,
    ) -> Result<AuthSession, String> {
        let mut headers = HeaderMap::new();
        headers.insert(UA_HEADER, HeaderValue::from_static(USER_AGENT));
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
        let bearer = HeaderValue::from_str(&format!("Bearer {}", access_token))
            .map_err(|_| "Invalid token format".to_string())?;
        headers.insert(AUTHORIZATION, bearer);

        let response = self
            .http
            .get(format!("{}/api/v1/user/me/", NEWTON_BASE_URL))
            .headers(headers)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        let status = response.status();
        if status.as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }

        if !status.is_success() {
            return Err(format!("Failed to load profile (HTTP {})", status.as_u16()));
        }

        let me = response
            .json::<NewtonMeResponse>()
            .await
            .map_err(|_| "Invalid profile response".to_string())?;

        let uid = me.uid.as_ref().map(|v| match v {
            serde_json::Value::String(s) => s.clone(),
            other => other.to_string(),
        });

        let official_name = {
            let parts: Vec<&str> = [me.first_name.as_deref(), me.last_name.as_deref()]
                .into_iter()
                .flatten()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect();
            if !parts.is_empty() {
                parts.join(" ")
            } else {
                me.username
                    .or(fallback_name)
                    .unwrap_or_else(|| "Student".to_string())
            }
        };

        let email = me.email.or(fallback_email);
        let phone = me.phone.or(fallback_phone);

        self.set_tokens(&access_token, refresh_token.as_deref());

        Ok(AuthSession {
            access_token,
            refresh_token,
            uid,
            name: official_name,
            email,
            phone,
            avatar: me.avatar,
        })
    }

    pub async fn fetch_degree_batches(&self, access_token: &str) -> Result<Vec<DegreeBatch>, String> {
        if self.get_tokens().is_none() {
            self.set_tokens(access_token, None);
        }

        let mut headers = HeaderMap::new();
        headers.insert(UA_HEADER, HeaderValue::from_static(USER_AGENT));
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
        let bearer = HeaderValue::from_str(&format!("Bearer {}", access_token))
            .map_err(|_| "Invalid token format".to_string())?;
        headers.insert(AUTHORIZATION, bearer);

        let response = self
            .http
            .get(format!(
                "{}/api/v2/course/all/applied/?pagination=false&completed=false",
                NEWTON_BASE_URL
            ))
            .headers(headers)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        if response.status().as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }

        if !response.status().is_success() {
            return Err(format!(
                "Course list fetch failed (HTTP {})",
                response.status().as_u16()
            ));
        }

        let data: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "Invalid course payload".to_string())?;

        let courses: Vec<&serde_json::Value> = if let Some(arr) = data.as_array() {
            arr.iter().collect()
        } else if let Some(arr) = data.get("results").and_then(|v| v.as_array()) {
            arr.iter().collect()
        } else {
            Vec::new()
        };

        let mut batches: Vec<DegreeBatch> = Vec::new();

        for course in courses {
            let children = match course.get("children_courses") {
                Some(v) if !v.is_null() => v,
                _ => continue,
            };

            let parent_title = course
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("Degree Programme");

            let containers: Vec<&serde_json::Value> = if let Some(arr) = children.as_array() {
                arr.iter().collect()
            } else if children.is_object() {
                vec![children]
            } else {
                Vec::new()
            };

            for container in containers {
                let admin_units = match container
                    .get("admin_unit_courses")
                    .and_then(|v| v.as_array())
                {
                    Some(arr) if !arr.is_empty() => arr,
                    _ => continue,
                };

                for unit in admin_units {
                    let hash = match unit.get("hash").and_then(|v| v.as_str()) {
                        Some(h) if !h.is_empty() => h.to_string(),
                        _ => continue,
                    };

                    let short_label = unit
                        .get("short_display_name")
                        .and_then(|v| v.as_str())
                        .or_else(|| unit.get("title").and_then(|v| v.as_str()))
                        .unwrap_or(&hash)
                        .to_string();

                    let status_lower = unit
                        .get("status")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_lowercase();

                    let is_ongoing = unit
                        .get("is_ongoing")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false)
                        || status_lower == "ongoing"
                        || short_label.to_lowercase().contains("ongoing")
                        || parent_title.to_lowercase().contains("ongoing");

                    let is_active = unit
                        .get("is_active_admin_unit_course")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false)
                        || unit
                            .get("is_active")
                            .and_then(|v| v.as_bool())
                            .unwrap_or(false)
                        || status_lower == "active"
                        || is_ongoing;

                    let raw_subjects = unit
                        .get("learning_unit_courses")
                        .and_then(|v| v.as_array())
                        .cloned()
                        .unwrap_or_default();

                    let subjects: Vec<SubjectStub> = raw_subjects
                        .iter()
                        .filter_map(|s| {
                            let s_hash = s.get("hash").and_then(|v| v.as_str())?.to_string();
                            let raw_title = s
                                .get("title")
                                .and_then(|v| v.as_str())
                                .or_else(|| s.get("name").and_then(|v| v.as_str()))
                                .unwrap_or("");

                            let clean_subtitle =
                                if let Some((_, rest)) = raw_title.split_once(" - ") {
                                    rest.trim().to_string()
                                } else {
                                    raw_title.to_string()
                                };

                            let s_name = s
                                .get("short_display_name")
                                .and_then(|v| v.as_str())
                                .or_else(|| s.get("title").and_then(|v| v.as_str()))
                                .unwrap_or(&s_hash)
                                .to_string();

                            Some(SubjectStub {
                                hash: s_hash,
                                name: s_name,
                                full_name: clean_subtitle,
                            })
                        })
                        .collect();

                    batches.push(DegreeBatch {
                        hash,
                        label: short_label.clone(),
                        full_label: format!("{} – {}", parent_title, short_label),
                        is_active,
                        is_ongoing,
                        subjects,
                    });
                }
            }
        }

        batches.sort_by(|a, b| {
            b.is_ongoing
                .cmp(&a.is_ongoing)
                .then_with(|| b.is_active.cmp(&a.is_active))
                .then_with(|| {
                    let sem_a = Self::parse_semester_rank(if a.label.is_empty() {
                        &a.full_label
                    } else {
                        &a.label
                    });
                    let sem_b = Self::parse_semester_rank(if b.label.is_empty() {
                        &b.full_label
                    } else {
                        &b.label
                    });
                    sem_b.cmp(&sem_a)
                })
                .then_with(|| a.label.cmp(&b.label))
        });

        Ok(batches)
    }

    fn build_metric(completed: u64, total: u64) -> AcademicMetric {
        let pct = if total > 0 {
            (completed as f64 / total as f64) * 100.0
        } else {
            0.0
        };
        AcademicMetric {
            completed,
            total,
            pct,
            pending: total.saturating_sub(completed),
        }
    }

    pub async fn fetch_batch_performance(
        &self,
        access_token: &str,
        batch_hash: &str,
    ) -> Result<BatchPerformanceMetrics, String> {
        let mut headers = HeaderMap::new();
        headers.insert(UA_HEADER, HeaderValue::from_static(USER_AGENT));
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
        let bearer = HeaderValue::from_str(&format!("Bearer {}", access_token))
            .map_err(|_| "Invalid token format".to_string())?;
        headers.insert(AUTHORIZATION, bearer);

        let response = self
            .http
            .get(format!(
                "{}/api/v2/course/h/{}/self_performance/",
                NEWTON_BASE_URL, batch_hash
            ))
            .headers(headers)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        if response.status().as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }

        if !response.status().is_success() {
            return Err(format!(
                "Performance fetch failed (HTTP {})",
                response.status().as_u16()
            ));
        }

        let data: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "Invalid performance payload".to_string())?;

        let num = |key: &str| data.get(key).and_then(|v| v.as_u64()).unwrap_or(0);

        let total_lectures = num("total_lectures");
        let total_lectures_attended = num("total_lectures_attended");

        let assign_total = num("total_assignment_questions");
        let assign_completed = num("total_completed_assignment_questions");

        let quiz_total = num("total_assessments");
        let quiz_completed = num("total_completed_assessments");

        let contest_total = num("total_contest_questions") + num("total_contest_assessments");
        let contest_completed =
            num("total_completed_contest_questions") + num("total_completed_contest_assessments");

        Ok(BatchPerformanceMetrics {
            total_lectures,
            total_lectures_attended,
            assignments: Self::build_metric(assign_completed, assign_total),
            quizzes: Self::build_metric(quiz_completed, quiz_total),
            contests: Self::build_metric(contest_completed, contest_total),
        })
    }

    fn bearer_headers(access_token: &str) -> Result<HeaderMap, String> {
        let mut headers = HeaderMap::new();
        headers.insert(UA_HEADER, HeaderValue::from_static(USER_AGENT));
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
        let bearer = HeaderValue::from_str(&format!("Bearer {}", access_token))
            .map_err(|_| "Invalid token format".to_string())?;
        headers.insert(AUTHORIZATION, bearer);
        Ok(headers)
    }

    async fn fetch_lectures_page(
        http: Client,
        access_token: String,
        batch_hash: String,
        offset: usize,
    ) -> Result<(Vec<LectureItem>, usize), String> {
        let headers = Self::bearer_headers(&access_token)?;
        let url = format!(
            "{}/api/v2/course/h/{}/lecture/all/?limit=100&offset={}",
            NEWTON_BASE_URL, batch_hash, offset
        );
        let response = http
            .get(url)
            .headers(headers)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        if response.status().as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }
        if !response.status().is_success() {
            return Err(format!("Lectures fetch failed (HTTP {})", response.status().as_u16()));
        }

        let data: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "Invalid lectures payload".to_string())?;

        let count = data.get("count").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
        let results: Vec<LectureItem> = data
            .get("results")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_default();

        Ok((results, count))
    }

    pub async fn fetch_all_lectures(
        &self,
        access_token: &str,
        batch_hash: &str,
    ) -> Result<Vec<LectureItem>, String> {
        let (mut all, count) = Self::fetch_lectures_page(
            self.http.clone(),
            access_token.to_string(),
            batch_hash.to_string(),
            0,
        )
        .await?;

        if count > 100 {
            let mut handles = Vec::new();
            let mut offset = 100;
            while offset < count {
                let http = self.http.clone();
                let token = access_token.to_string();
                let hash = batch_hash.to_string();
                handles.push(tokio::spawn(async move {
                    Self::fetch_lectures_page(http, token, hash, offset).await
                }));
                offset += 100;
            }

            for handle in handles {
                match handle.await {
                    Ok(Ok((mut page, _))) => all.append(&mut page),
                    Ok(Err(err)) if err == "UNAUTHORIZED" => return Err(err),
                    _ => {}
                }
            }
        }

        all.sort_by(|a, b| b.start_timestamp.cmp(&a.start_timestamp));
        Ok(all)
    }

    pub async fn fetch_course_lecture_recordings(
        &self,
        access_token: &str,
        course_hash: &str,
    ) -> Result<HashMap<String, Vec<LectureVideoRecording>>, String> {
        let mut map: HashMap<String, Vec<LectureVideoRecording>> = HashMap::new();
        let limit = 500usize;
        let mut offset = 0usize;

        loop {
            let headers = Self::bearer_headers(access_token)?;
            let url = format!(
                "{}/api/v1/course/h/{}/lecture/all/?past=true&limit={}&offset={}",
                NEWTON_BASE_URL, course_hash, limit, offset
            );
            let response = self
                .http
                .get(url)
                .headers(headers)
                .send()
                .await
                .map_err(|_| "Network error".to_string())?;

            if response.status().as_u16() == 401 {
                return Err("UNAUTHORIZED".to_string());
            }
            if !response.status().is_success() {
                return Err(format!(
                    "Lecture recordings fetch failed (HTTP {})",
                    response.status().as_u16()
                ));
            }

            let data: serde_json::Value = response
                .json()
                .await
                .map_err(|_| "Invalid lecture recordings payload".to_string())?;

            let count = data.get("count").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let results = data
                .get("results")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();

            if results.is_empty() {
                break;
            }

            for item in &results {
                let Some(hash) = item.get("hash").and_then(|v| v.as_str()) else {
                    continue;
                };
                let Some(raw_recs) = item.get("video_session_recordings") else {
                    continue;
                };
                let recs: Vec<LectureVideoRecording> =
                    serde_json::from_value(raw_recs.clone()).unwrap_or_default();
                if !recs.is_empty() {
                    map.insert(hash.to_string(), recs);
                }
            }

            offset += results.len();
            if offset >= count || offset >= 5000 {
                break;
            }
        }

        Ok(map)
    }

    pub async fn fetch_assignments(
        &self,
        access_token: &str,
        batch_hash: &str,
    ) -> Result<Vec<AssignmentItem>, String> {
        let headers = Self::bearer_headers(access_token)?;
        let url = format!(
            "{}/api/v2/course/h/{}/assignment/all/?limit=50&offset=0&attempt_statuses=&difficulty_types=&filter_topic_slugs=",
            NEWTON_BASE_URL, batch_hash
        );
        let response = self
            .http
            .get(url)
            .headers(headers)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        if response.status().as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }
        if !response.status().is_success() {
            return Err(format!("Assignments fetch failed (HTTP {})", response.status().as_u16()));
        }

        let data: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "Invalid assignments payload".to_string())?;

        let results: Vec<AssignmentItem> = data
            .get("results")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_default();

        Ok(results)
    }

    fn is_safe_segment(raw: &str) -> bool {
        !raw.is_empty()
            && raw.len() <= 128
            && raw
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    }

    fn playground_slug_for_question_type(question_type: i64) -> Option<&'static str> {
        match question_type {
            1 => Some("markup"),
            2 => Some("subjective"),
            3 => Some("code"),
            4 => Some("project"),
            5 => Some("game"),
            6 => Some("newtonbox"),
            7 => Some("spreadsheet"),
            8 => Some("subjective"),
            9 => Some("newton-box"),
            10 => Some("code"),
            11 => Some("subjective"),
            12 => Some("subjective"),
            13 => Some("database"),
            15 => Some("markup"),
            16 => Some("subjective"),
            18 => Some("system-design"),
            _ => None,
        }
    }

    fn parse_flexible_f64(value: Option<&serde_json::Value>) -> Option<f64> {
        match value {
            Some(serde_json::Value::Number(n)) => n.as_f64(),
            Some(serde_json::Value::String(s)) => s.trim().parse::<f64>().ok(),
            _ => None,
        }
    }

    fn extract_api_error(data: &serde_json::Value, fallback: String) -> String {
        data.get("message")
            .or_else(|| data.get("detail"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .unwrap_or(fallback)
    }

    pub async fn fetch_assignment_details(
        &self,
        access_token: &str,
        course_hash: &str,
        assignment_hash: &str,
    ) -> Result<AssignmentDetailResponse, String> {
        if !Self::is_safe_segment(course_hash) || !Self::is_safe_segment(assignment_hash) {
            return Err("Invalid assignment identifier".to_string());
        }

        let headers = Self::bearer_headers(access_token)?;
        let url = format!(
            "{}/api/v1/course/h/{}/assignment/h/{}/details/",
            NEWTON_BASE_URL, course_hash, assignment_hash
        );
        let response = self
            .http
            .get(url)
            .headers(headers)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        let status = response.status();
        if status.as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }

        let data: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "Invalid assignment details payload".to_string())?;

        if !status.is_success() {
            return Err(Self::extract_api_error(
                &data,
                format!("Assignment details fetch failed (HTTP {})", status.as_u16()),
            ));
        }

        let assignment = data
            .get("assignment")
            .ok_or_else(|| "Invalid assignment details payload".to_string())?;

        let mut mappings_by_q: HashMap<String, &serde_json::Value> = HashMap::new();
        if let Some(mappings) = data
            .get("assignment_course_user_question_mappings")
            .and_then(|v| v.as_array())
        {
            for mapping in mappings {
                if let Some(q_hash) = mapping
                    .get("assignment_question")
                    .and_then(|aq| aq.get("hash"))
                    .and_then(|v| v.as_str())
                {
                    mappings_by_q.insert(q_hash.to_string(), mapping);
                }
            }
        }

        let mut questions: Vec<AssignmentDetailQuestion> = Vec::new();
        if let Some(raw_questions) = assignment
            .get("assignment_questions")
            .and_then(|v| v.as_array())
        {
            for q in raw_questions {
                let Some(q_hash) = q.get("hash").and_then(|v| v.as_str()) else {
                    continue;
                };
                let title = q
                    .get("question_title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Untitled Question")
                    .to_string();

                let mapping = mappings_by_q.get(q_hash).copied();
                let started = mapping.is_some();
                let completed = mapping
                    .and_then(|m| m.get("completed"))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let all_test_case_passed = mapping
                    .and_then(|m| m.get("all_test_case_passed"))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let hide_playground = mapping
                    .and_then(|m| m.get("hide_playground"))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let earned_marks = mapping.and_then(|m| Self::parse_flexible_f64(m.get("marks")));
                let max_test_case_passed = mapping
                    .and_then(|m| m.get("max_test_case_passed"))
                    .and_then(|v| v.as_u64());

                let (earnable_points, earned_points) = match q.get("earnable_points") {
                    Some(serde_json::Value::Object(obj)) => (
                        Self::parse_flexible_f64(obj.get("earnable_points")),
                        Self::parse_flexible_f64(obj.get("earned_points")),
                    ),
                    Some(other) => (Self::parse_flexible_f64(Some(other)), None),
                    None => (None, None),
                };

                let topics = q
                    .get("topics")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|t| {
                                if let Some(s) = t.as_str() {
                                    Some(s.to_string())
                                } else {
                                    t.get("title")
                                        .and_then(|v| v.as_str())
                                        .map(ToOwned::to_owned)
                                }
                            })
                            .collect()
                    })
                    .unwrap_or_default();

                let non_empty_str = |key: &str| {
                    q.get(key)
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(ToOwned::to_owned)
                };

                questions.push(AssignmentDetailQuestion {
                    hash: q_hash.to_string(),
                    question_title: title,
                    question_text: non_empty_str("question_text"),
                    difficulty_type: q.get("difficulty_type").and_then(|v| v.as_i64()),
                    question_type: q.get("question_type").and_then(|v| v.as_i64()),
                    question_type_text: non_empty_str("question_type_text"),
                    earnable_points,
                    earned_points,
                    max_marks: Self::parse_flexible_f64(q.get("max_marks")),
                    earned_marks,
                    number_of_test_cases: q.get("number_of_test_cases").and_then(|v| v.as_u64()),
                    max_test_case_passed,
                    input: non_empty_str("input"),
                    output: non_empty_str("output"),
                    constraints: non_empty_str("constraints"),
                    example: non_empty_str("example"),
                    topics,
                    started,
                    completed,
                    all_test_case_passed,
                    hide_playground,
                });
            }
        }

        let total_questions = questions.len() as u64;
        let completed_questions = questions.iter().filter(|q| q.completed).count() as u64;
        let percentage_complete = data
            .get("percentage_complete")
            .and_then(|v| v.as_f64())
            .unwrap_or_else(|| {
                if total_questions > 0 {
                    (completed_questions as f64 / total_questions as f64) * 100.0
                } else {
                    0.0
                }
            });

        let course = assignment.get("course");
        let resolved_course_hash = course
            .and_then(|c| c.get("hash"))
            .and_then(|v| v.as_str())
            .unwrap_or(course_hash)
            .to_string();
        let resolved_course_name = course
            .and_then(|c| {
                c.get("short_display_name")
                    .and_then(|v| v.as_str())
                    .or_else(|| c.get("title").and_then(|v| v.as_str()))
            })
            .unwrap_or("")
            .to_string();

        Ok(AssignmentDetailResponse {
            hash: assignment
                .get("hash")
                .and_then(|v| v.as_str())
                .unwrap_or(assignment_hash)
                .to_string(),
            course_hash: resolved_course_hash,
            course_name: resolved_course_name,
            title: assignment
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("Assignment")
                .to_string(),
            syllabus: assignment
                .get("syllabus")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned),
            end_timestamp: data
                .get("end_timestamp")
                .cloned()
                .filter(|v| !v.is_null())
                .or_else(|| assignment.get("end_timestamp").cloned().filter(|v| !v.is_null())),
            completed: data
                .get("completed")
                .and_then(|v| v.as_bool())
                .unwrap_or(false),
            total_questions,
            completed_questions,
            percentage_complete,
            questions,
        })
    }

    pub async fn resolve_question_playground(
        &self,
        access_token: &str,
        course_hash: &str,
        assignment_hash: &str,
        question_hash: &str,
    ) -> Result<ResolvedPlayground, String> {
        if !Self::is_safe_segment(course_hash)
            || !Self::is_safe_segment(assignment_hash)
            || !Self::is_safe_segment(question_hash)
        {
            return Err("Invalid question identifier".to_string());
        }

        let headers = Self::bearer_headers(access_token)?;
        let url = format!(
            "{}/api/v1/course/h/{}/assignment/h/{}/question/h/{}/details/",
            NEWTON_BASE_URL, course_hash, assignment_hash, question_hash
        );
        let response = self
            .http
            .get(url)
            .headers(headers)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        let status = response.status();
        if status.as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }

        let data: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "Invalid playground details payload".to_string())?;

        if !status.is_success() {
            return Err(Self::extract_api_error(
                &data,
                format!("Could not open question (HTTP {})", status.as_u16()),
            ));
        }

        let playground_hash = data
            .get("hash")
            .and_then(|v| v.as_str())
            .filter(|s| Self::is_safe_segment(s))
            .ok_or_else(|| "Playground link was not returned for this question".to_string())?
            .to_string();

        let question_type = data
            .get("assignment_question")
            .and_then(|aq| aq.get("question_type"))
            .and_then(|v| v.as_i64());

        let fallback_slug = data
            .get("type")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| Self::is_safe_segment(s));

        let playground_type = question_type
            .and_then(Self::playground_slug_for_question_type)
            .or(fallback_slug)
            .ok_or_else(|| "This question type is not supported in a playground popup yet.".to_string())?
            .to_string();

        let playground_url = format!(
            "{}/playground/{}/{}/",
            NEWTON_BASE_URL, playground_type, playground_hash
        );

        Ok(ResolvedPlayground {
            playground_hash,
            playground_type,
            url: playground_url,
            question_type,
        })
    }

    pub async fn fetch_assessments(
        &self,
        access_token: &str,
        batch_hash: &str,
    ) -> Result<Vec<AssessmentItem>, String> {
        let headers = Self::bearer_headers(access_token)?;
        let url = format!(
            "{}/api/v2/course/h/{}/assessment/all/?limit=50&offset=0&attempt_statuses=&filter_topic_slugs=&sub_types=",
            NEWTON_BASE_URL, batch_hash
        );
        let response = self
            .http
            .get(url)
            .headers(headers)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        if response.status().as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }
        if !response.status().is_success() {
            return Err(format!("Assessments fetch failed (HTTP {})", response.status().as_u16()));
        }

        let data: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "Invalid assessments payload".to_string())?;

        let results: Vec<AssessmentItem> = data
            .get("results")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_default();

        Ok(results)
    }

    fn parse_assessment_choices(mcq: &serde_json::Value) -> Vec<AssessmentQuestionChoice> {
        let slots = [
            ("A", 1_i64, "choice_A_text", "choice_A_image"),
            ("B", 2_i64, "choice_B_text", "choice_B_image"),
            ("C", 3_i64, "choice_C_text", "choice_C_image"),
            ("D", 4_i64, "choice_D_text", "choice_D_image"),
            ("E", 5_i64, "choice_E_text", "choice_E_image"),
        ];

        let mut choices = Vec::new();
        for (letter, index, text_key, img_key) in slots {
            let text = mcq
                .get(text_key)
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .map(ToOwned::to_owned);
            let image = mcq
                .get(img_key)
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned);
            if text.is_some() || image.is_some() {
                choices.push(AssessmentQuestionChoice {
                    value: letter.to_string(),
                    index,
                    text,
                    image,
                });
            }
        }
        choices
    }

    fn parse_flexible_i64(value: Option<&serde_json::Value>) -> Option<i64> {
        match value {
            Some(serde_json::Value::Number(n)) => n.as_i64(),
            Some(serde_json::Value::String(s)) => s.trim().parse::<i64>().ok(),
            _ => None,
        }
    }

    fn extract_correct_answer(mcq: &serde_json::Value) -> Option<String> {
        mcq.get("correct_puzzle_answer")
            .or_else(|| mcq.get("correct_answer"))
            .or_else(|| mcq.get("puzzle_answer"))
            .and_then(|v| match v {
                serde_json::Value::String(s) => {
                    let t = s.trim();
                    if t.is_empty() {
                        None
                    } else {
                        Some(t.to_string())
                    }
                }
                serde_json::Value::Number(n) => Some(n.to_string()),
                _ => None,
            })
    }

    fn parse_match_the_columns(mcq: &serde_json::Value) -> Option<MatchTheColumnsData> {
        let raw = mcq.get("match_the_columns")?;
        if raw.is_null() {
            return None;
        }
        let left_items: Vec<MatchColumnLeftItem> = raw
            .get("left_items")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| {
                        let identifier = item.get("identifier").and_then(|v| v.as_str())?;
                        let text = item
                            .get("text")
                            .and_then(|v| v.as_str())
                            .unwrap_or(identifier);
                        Some(MatchColumnLeftItem {
                            identifier: identifier.to_string(),
                            text: text.to_string(),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        let right_items: Vec<MatchColumnRightItem> = raw
            .get("right_items")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| {
                        let text = item.get("text").and_then(|v| v.as_str())?;
                        Some(MatchColumnRightItem {
                            text: text.to_string(),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();

        if left_items.is_empty() || right_items.is_empty() {
            None
        } else {
            Some(MatchTheColumnsData {
                left_items,
                right_items,
            })
        }
    }

    fn parse_key_value_mappings(mcq: &serde_json::Value) -> Vec<KeyValueAnswerMapping> {
        mcq.get("key_value_correct_answer_mappings")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| {
                        let name = item.get("name").and_then(|v| v.as_str())?;
                        let display_text = item
                            .get("display_text")
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(ToOwned::to_owned);
                        let correct_answer = item.get("correct_answer").and_then(|v| match v {
                            serde_json::Value::String(s) => Some(s.to_string()),
                            serde_json::Value::Number(n) => Some(n.to_string()),
                            _ => None,
                        });
                        Some(KeyValueAnswerMapping {
                            name: name.to_string(),
                            display_text,
                            correct_answer,
                        })
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    pub async fn fetch_assessment_details(
        &self,
        access_token: &str,
        course_hash: &str,
        assessment_hash: &str,
    ) -> Result<AssessmentDetailResponse, String> {
        if !Self::is_safe_segment(course_hash) || !Self::is_safe_segment(assessment_hash) {
            return Err("Invalid quiz identifier".to_string());
        }

        let headers = Self::bearer_headers(access_token)?;
        let url = format!(
            "{}/api/v1/course/h/{}/assessment/h/{}/questions/",
            NEWTON_BASE_URL, course_hash, assessment_hash
        );
        let response = self
            .http
            .get(url)
            .headers(headers)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        let status = response.status();
        if status.as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }

        let data: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "Invalid quiz payload".to_string())?;

        if !status.is_success() {
            return Err(Self::extract_api_error(
                &data,
                format!("Quiz fetch failed (HTTP {})", status.as_u16()),
            ));
        }

        let mut questions = Vec::new();
        if let Some(raw_questions) = data.get("questions").and_then(|v| v.as_array()) {
            for item in raw_questions {
                let Some(q_hash) = item.get("hash").and_then(|v| v.as_str()) else {
                    continue;
                };
                let mcq = item
                    .get("multiple_choice_question")
                    .unwrap_or(&serde_json::Value::Null);

                let question_type = mcq
                    .get("question_type")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(1);
                let question_text = mcq
                    .get("question_text")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let question_thumbnail = mcq
                    .get("question_thumbnail")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToOwned::to_owned);
                let choices = Self::parse_assessment_choices(mcq);

                let marked_choice = Self::parse_flexible_i64(item.get("marked_choice"));
                let correct_choice = Self::parse_flexible_i64(mcq.get("correct_choice"));
                let correct_choice_explanation = mcq
                    .get("correct_choice_explanation")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToOwned::to_owned);
                let correct_answer = Self::extract_correct_answer(mcq);

                let earnable_points = match item.get("earnable_points") {
                    Some(serde_json::Value::Object(obj)) => {
                        Self::parse_flexible_f64(obj.get("earnable_points"))
                    }
                    Some(other) => Self::parse_flexible_f64(Some(other)),
                    None => None,
                };

                let input_answer = item
                    .get("input_answer")
                    .cloned()
                    .filter(|v| !v.is_null());
                let match_the_columns = Self::parse_match_the_columns(mcq);
                let key_value_correct_answer_mappings = Self::parse_key_value_mappings(mcq);

                questions.push(AssessmentDetailQuestion {
                    hash: q_hash.to_string(),
                    question_hash: mcq
                        .get("hash")
                        .and_then(|v| v.as_str())
                        .map(ToOwned::to_owned),
                    question_type,
                    question_text,
                    question_thumbnail,
                    choices,
                    marked_choice,
                    input_answer,
                    input_puzzle_answer: item
                        .get("input_puzzle_answer")
                        .and_then(|v| v.as_str())
                        .map(ToOwned::to_owned),
                    marked_for_review: item
                        .get("marked_for_review")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false),
                    total_marks: Self::parse_flexible_f64(item.get("total_marks")),
                    earnable_points,
                    correct_choice,
                    correct_choice_explanation,
                    correct_answer,
                    match_the_columns,
                    key_value_correct_answer_mappings,
                });
            }
        }

        let course = data.get("course");
        let resolved_course_hash = course
            .and_then(|c| c.get("hash"))
            .and_then(|v| v.as_str())
            .unwrap_or(course_hash)
            .to_string();
        let resolved_course_name = course
            .and_then(|c| {
                c.get("short_display_name")
                    .and_then(|v| v.as_str())
                    .or_else(|| c.get("title").and_then(|v| v.as_str()))
            })
            .unwrap_or("")
            .to_string();
        let requires_exam_code = data
            .get("exam_code")
            .and_then(|v| v.as_str())
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
        let total_questions = data
            .get("total_questions")
            .and_then(|v| v.as_u64())
            .unwrap_or(questions.len() as u64);

        Ok(AssessmentDetailResponse {
            hash: data
                .get("hash")
                .and_then(|v| v.as_str())
                .unwrap_or(assessment_hash)
                .to_string(),
            course_hash: resolved_course_hash,
            course_name: resolved_course_name,
            title: data
                .get("assessment_title")
                .and_then(|v| v.as_str())
                .unwrap_or("Quiz")
                .to_string(),
            sub_title: data
                .get("assessment_sub_title")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned),
            completed: data
                .get("completed")
                .and_then(|v| v.as_bool())
                .unwrap_or(false),
            is_proctored_exam: data
                .get("is_proctored_exam")
                .and_then(|v| v.as_bool())
                .unwrap_or(false),
            requires_exam_code,
            total_questions,
            max_marks: Self::parse_flexible_f64(data.get("max_marks")),
            remaining_duration: data
                .get("remaining_duration")
                .cloned()
                .filter(|v| !v.is_null()),
            end_timestamp: data.get("end_timestamp").cloned().filter(|v| !v.is_null()),
            questions,
        })
    }

    pub async fn save_assessment_answer(
        &self,
        access_token: &str,
        course_hash: &str,
        assessment_hash: &str,
        question_hash: &str,
        value: serde_json::Value,
        client_marked_at: i64,
    ) -> Result<(), String> {
        if !Self::is_safe_segment(course_hash)
            || !Self::is_safe_segment(assessment_hash)
            || !Self::is_safe_segment(question_hash)
        {
            return Err("Invalid quiz question identifier".to_string());
        }

        let headers = Self::bearer_headers(access_token)?;
        let url = format!(
            "{}/api/v1/course/h/{}/assessment/h/{}/question/",
            NEWTON_BASE_URL, course_hash, assessment_hash
        );
        let payload = json!({
            "hash": question_hash,
            "value": value,
            "client_marked_at": client_marked_at
        });

        let response = self
            .http
            .post(url)
            .headers(headers)
            .json(&payload)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        let status = response.status();
        if status.as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }

        if !status.is_success() {
            let data: serde_json::Value = response.json().await.unwrap_or_default();
            return Err(Self::extract_api_error(
                &data,
                format!("Failed to save answer (HTTP {})", status.as_u16()),
            ));
        }

        Ok(())
    }

    fn marked_for_review_wire_value(marked_for_review: bool) -> &'static str {
        if marked_for_review {
            "1"
        } else {
            "0"
        }
    }

    pub async fn toggle_assessment_review(
        &self,
        access_token: &str,
        course_hash: &str,
        assessment_hash: &str,
        question_hash: &str,
        marked_for_review: bool,
    ) -> Result<(), String> {
        if !Self::is_safe_segment(course_hash)
            || !Self::is_safe_segment(assessment_hash)
            || !Self::is_safe_segment(question_hash)
        {
            return Err("Invalid quiz question identifier".to_string());
        }

        let headers = Self::bearer_headers(access_token)?;
        let url = format!(
            "{}/api/v1/course/h/{}/assessment/h/{}/question/",
            NEWTON_BASE_URL, course_hash, assessment_hash
        );
        let payload = json!({
            "hash": question_hash,
            "marked_for_review": Self::marked_for_review_wire_value(marked_for_review)
        });

        let response = self
            .http
            .post(url)
            .headers(headers)
            .json(&payload)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        let status = response.status();
        if status.as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }

        if !status.is_success() {
            let data: serde_json::Value = response.json().await.unwrap_or_default();
            return Err(Self::extract_api_error(
                &data,
                format!("Failed to update review flag (HTTP {})", status.as_u16()),
            ));
        }

        Ok(())
    }

    pub async fn submit_assessment(
        &self,
        access_token: &str,
        course_hash: &str,
        assessment_hash: &str,
    ) -> Result<AssessmentDetailResponse, String> {
        if !Self::is_safe_segment(course_hash) || !Self::is_safe_segment(assessment_hash) {
            return Err("Invalid quiz identifier".to_string());
        }

        let headers = Self::bearer_headers(access_token)?;
        let url = format!(
            "{}/api/v1/course/h/{}/assessment/h/{}/questions/?auto_submit=false",
            NEWTON_BASE_URL, course_hash, assessment_hash
        );
        let response = self
            .http
            .post(url)
            .headers(headers)
            .json(&json!({}))
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        let status = response.status();
        if status.as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }

        let body_text = response.text().await.unwrap_or_default();
        let data: serde_json::Value = serde_json::from_str(&body_text).unwrap_or_default();

        if !status.is_success() {
            let already_completed = data
                .get("error_code")
                .and_then(|v| v.as_str())
                .map(|c| c == "E178")
                .unwrap_or(false);
            if !already_completed {
                return Err(Self::extract_api_error(
                    &data,
                    format!("Quiz submission failed (HTTP {})", status.as_u16()),
                ));
            }
        }

        self.fetch_assessment_details(access_token, course_hash, assessment_hash)
            .await
    }

    pub async fn fetch_contests(
        &self,
        access_token: &str,
        batch_hash: &str,
    ) -> Result<Vec<ContestItem>, String> {
        let headers_a = Self::bearer_headers(access_token)?;
        let headers_b = Self::bearer_headers(access_token)?;

        let assignment_url = format!(
            "{}/api/v2/course/h/{}/assignment/all/?limit=100&offset=0&attempt_statuses=&difficulty_types=&filter_topic_slugs=&is_contest=true",
            NEWTON_BASE_URL, batch_hash
        );
        let quiz_url = format!(
            "{}/api/v2/course/h/{}/assessment/all/?limit=100&offset=0&attempt_statuses=&filter_topic_slugs=&is_contest=true&sub_types=",
            NEWTON_BASE_URL, batch_hash
        );

        let http_a = self.http.clone();
        let http_b = self.http.clone();
        let assign_task =
            tokio::spawn(async move { http_a.get(assignment_url).headers(headers_a).send().await });
        let quiz_task =
            tokio::spawn(async move { http_b.get(quiz_url).headers(headers_b).send().await });

        let assign_res = assign_task
            .await
            .map_err(|_| "Network error".to_string())?
            .map_err(|_| "Network error".to_string())?;
        let quiz_res = quiz_task
            .await
            .map_err(|_| "Network error".to_string())?
            .map_err(|_| "Network error".to_string())?;

        if assign_res.status().as_u16() == 401 || quiz_res.status().as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }
        if !assign_res.status().is_success() {
            return Err(format!(
                "Assignment contests fetch failed (HTTP {})",
                assign_res.status().as_u16()
            ));
        }
        if !quiz_res.status().is_success() {
            return Err(format!(
                "Quiz contests fetch failed (HTTP {})",
                quiz_res.status().as_u16()
            ));
        }

        let assign_data: serde_json::Value = assign_res
            .json()
            .await
            .map_err(|_| "Invalid assignment contests payload".to_string())?;
        let quiz_data: serde_json::Value = quiz_res
            .json()
            .await
            .map_err(|_| "Invalid quiz contests payload".to_string())?;

        let mut contests: Vec<ContestItem> = Vec::new();

        if let Some(raw_list) = assign_data.get("results").and_then(|v| v.as_array()) {
            for item in raw_list {
                let Some(hash) = item.get("hash").and_then(|v| v.as_str()) else {
                    continue;
                };
                let course_hash = item
                    .get("course")
                    .and_then(|c| c.get("hash").and_then(|v| v.as_str()))
                    .unwrap_or("")
                    .to_string();
                let title = item
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Contest")
                    .to_string();
                let course_name = item
                    .get("course")
                    .and_then(|c| {
                        c.get("short_display_name")
                            .or_else(|| c.get("title"))
                            .and_then(|v| v.as_str())
                    })
                    .unwrap_or("")
                    .to_string();

                let questions = item
                    .get("assignment_questions")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();

                let mut earned = 0.0;
                let mut total = 0.0;
                let mut attempted = false;
                let mut first_deadline: Option<String> = None;

                for q in &questions {
                    let q_earned = q.get("earned_points").and_then(|v| v.as_f64()).unwrap_or(0.0);
                    let q_total = q.get("earnable_points").and_then(|v| v.as_f64()).unwrap_or(0.0);
                    let status = q.get("attempt_status").and_then(|v| v.as_i64()).unwrap_or(1);

                    earned += q_earned;
                    total += q_total;
                    if status >= 2 || q_earned > 0.0 {
                        attempted = true;
                    }
                    if first_deadline.is_none() {
                        first_deadline = q
                            .get("deadline")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                    }
                }

                let date = first_deadline.or_else(|| {
                    item.get("start_timestamp")
                        .and_then(|v| v.as_i64())
                        .map(|ts| ts.to_string())
                });

                contests.push(ContestItem {
                    hash: hash.to_string(),
                    course_hash,
                    kind: "assignment".to_string(),
                    title,
                    course_name,
                    date,
                    attempted,
                    earned,
                    total,
                });
            }
        }

        if let Some(raw_list) = quiz_data.get("results").and_then(|v| v.as_array()) {
            for item in raw_list {
                let Some(hash) = item.get("hash").and_then(|v| v.as_str()) else {
                    continue;
                };
                let course_hash = item
                    .get("course")
                    .and_then(|c| c.get("hash").and_then(|v| v.as_str()))
                    .unwrap_or("")
                    .to_string();
                let title = item
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Quiz Contest")
                    .to_string();
                let course_name = item
                    .get("course")
                    .and_then(|c| {
                        c.get("short_display_name")
                            .or_else(|| c.get("title"))
                            .and_then(|v| v.as_str())
                    })
                    .unwrap_or("")
                    .to_string();

                let mapping = item.get("course_user_assessment_mapping");
                let attempted = mapping
                    .and_then(|m| m.get("completed").and_then(|v| v.as_bool()))
                    .unwrap_or(false);

                let earned = mapping
                    .and_then(|m| m.get("solved_question_count").and_then(|v| v.as_f64()))
                    .unwrap_or(0.0);
                let total = mapping
                    .and_then(|m| m.get("total_question_count").and_then(|v| v.as_f64()))
                    .unwrap_or(0.0);

                let date = item
                    .get("start_timestamp")
                    .or_else(|| item.get("end_timestamp"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());

                contests.push(ContestItem {
                    hash: hash.to_string(),
                    course_hash,
                    kind: "quiz".to_string(),
                    title,
                    course_name,
                    date,
                    attempted,
                    earned,
                    total,
                });
            }
        }

        Ok(contests)
    }

    pub async fn download_asset(
        &self,
        url: &str,
        preferred_name: Option<&str>,
    ) -> Result<String, String> {
        let parsed = Url::parse(url).map_err(|_| "Invalid asset URL".to_string())?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err("Only http and https URLs can be downloaded".to_string());
        }

        let response = self
            .http
            .get(parsed.clone())
            .header(UA_HEADER, HeaderValue::from_static(USER_AGENT))
            .header(ACCEPT, HeaderValue::from_static("*/*"))
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        if !response.status().is_success() {
            return Err(format!(
                "Download failed (HTTP {})",
                response.status().as_u16()
            ));
        }

        let header_filename = response
            .headers()
            .get(CONTENT_DISPOSITION)
            .and_then(|v| v.to_str().ok())
            .and_then(parse_content_disposition_filename);

        let url_filename = parsed
            .path_segments()
            .and_then(|segments| segments.filter(|s| !s.is_empty()).next_back())
            .map(decode_percent);

        let mut base_name = preferred_name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or(header_filename)
            .or_else(|| url_filename.clone())
            .map(|s| sanitize_filename(&s))
            .unwrap_or_else(|| "lecture-asset".to_string());

        if split_stem_and_ext(&base_name).1.is_none() {
            if let Some(ext) = url_filename.as_deref().and_then(|u| split_stem_and_ext(u).1) {
                base_name = format!("{}.{}", base_name, ext);
            }
        }
        base_name = truncate_filename(&base_name, 180);

        let home = std::env::var_os("HOME")
            .ok_or_else(|| "Could not resolve home directory".to_string())?;
        let downloads_dir = PathBuf::from(home).join("Downloads");
        fs::create_dir_all(&downloads_dir)
            .map_err(|e| format!("Failed to access Downloads folder: {}", e))?;

        let bytes = response
            .bytes()
            .await
            .map_err(|_| "Failed to read asset bytes".to_string())?;

        let (dest, mut file) = create_unique_file(&downloads_dir, &base_name)?;
        if let Err(e) = file.write_all(&bytes) {
            let _ = fs::remove_file(&dest);
            return Err(format!("Failed to save file: {}", e));
        }

        Ok(dest.to_string_lossy().into_owned())
    }

    pub async fn fetch_lecture_slots(
        &self,
        access_token: &str,
        batch_hash: &str,
        course_hashes: &[String],
        start_timestamp: i64,
        end_timestamp: i64,
    ) -> Result<Vec<LectureSlotItem>, String> {
        let headers = Self::bearer_headers(access_token)?;
        let filter_courses = course_hashes.join(",");
        let url = format!(
            "{}/api/v2/course/h/{}/lecture_slot/all/?pagination=false&start_timestamp={}&end_timestamp={}&filter_course_hashes={}",
            NEWTON_BASE_URL, batch_hash, start_timestamp, end_timestamp, filter_courses
        );

        let response = self
            .http
            .get(url)
            .headers(headers)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        if response.status().as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }
        if !response.status().is_success() {
            return Err(format!(
                "Lecture slots fetch failed (HTTP {})",
                response.status().as_u16()
            ));
        }

        let data: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "Invalid lecture slots payload".to_string())?;

        let raw_list = if let Some(arr) = data.as_array() {
            arr.clone()
        } else if let Some(arr) = data.get("results").and_then(|v| v.as_array()) {
            arr.clone()
        } else {
            Vec::new()
        };

        let mut slots: Vec<LectureSlotItem> = raw_list
            .iter()
            .filter_map(|item| {
                let hash = item.get("hash").and_then(|v| v.as_str())?.to_string();
                let start_timestamp = item.get("start_timestamp").and_then(|v| v.as_i64())?;
                let end_timestamp = item.get("end_timestamp").and_then(|v| v.as_i64())?;

                let course = item.get("course");
                let course_hash = course
                    .and_then(|c| c.get("hash").and_then(|v| v.as_str()))
                    .unwrap_or("")
                    .to_string();
                let course_name = course
                    .and_then(|c| {
                        c.get("short_display_name")
                            .or_else(|| c.get("title"))
                            .and_then(|v| v.as_str())
                    })
                    .unwrap_or("Class")
                    .to_string();

                let additional_courses = item
                    .get("additional_courses")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|c| {
                                c.get("short_display_name")
                                    .or_else(|| c.get("title"))
                                    .and_then(|v| v.as_str())
                                    .map(|s| s.to_string())
                            })
                            .collect()
                    })
                    .unwrap_or_default();

                let instructor = item.get("instructor_user").and_then(|u| {
                    let first = u.get("first_name").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let last = u.get("last_name").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let combined = format!("{} {}", first, last).trim().to_string();
                    if combined.is_empty() {
                        u.get("username").and_then(|v| v.as_str()).map(|s| s.to_string())
                    } else {
                        Some(combined)
                    }
                });

                let room = item
                    .get("room")
                    .and_then(|r| r.get("name").and_then(|v| v.as_str()))
                    .map(|s| s.to_string());

                let is_offline = item
                    .get("is_offline_lecture")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);

                let can_join_lecture = item
                    .get("can_join_lecture")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);

                let lecture = item.get("lecture");
                let lecture_hash = lecture
                    .and_then(|l| l.get("hash").and_then(|v| v.as_str()))
                    .map(|s| s.to_string());
                let lecture_title = lecture
                    .and_then(|l| l.get("title").and_then(|v| v.as_str()))
                    .or_else(|| item.get("lecture_title").and_then(|v| v.as_str()))
                    .map(|s| s.to_string());

                let status = item.get("status").and_then(|v| v.as_i64()).unwrap_or(1);

                Some(LectureSlotItem {
                    hash,
                    start_timestamp,
                    end_timestamp,
                    course_hash,
                    course_name,
                    additional_courses,
                    instructor,
                    room,
                    is_offline,
                    can_join_lecture,
                    lecture_hash,
                    lecture_title,
                    status,
                })
            })
            .collect();

        slots.sort_by_key(|s| s.start_timestamp);
        Ok(slots)
    }

    pub async fn fetch_sheet_timetable(
        &self,
        campus: &str,
        sem: &str,
    ) -> Result<Option<SheetTimetablePayload>, String> {
        let url = format!(
            "{}/api/timetable?campus={}&sem={}",
            VOIDD_DISPATCHER_URL, campus, sem
        );

        let response = self
            .http
            .get(url)
            .header(ACCEPT, HeaderValue::from_static("application/json"))
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        if response.status().as_u16() == 404 {
            return Ok(None);
        }

        if !response.status().is_success() {
            return Err(format!(
                "Timetable fetch failed (HTTP {})",
                response.status().as_u16()
            ));
        }

        let payload: SheetTimetablePayload = response
            .json()
            .await
            .map_err(|_| "Invalid timetable payload".to_string())?;

        if payload.schedule.is_empty() {
            return Ok(None);
        }

        Ok(Some(payload))
    }

    pub async fn fetch_manifest(&self) -> Result<serde_json::Value, String> {
        let response = self
            .http
            .get(MANIFEST_URL)
            .header(ACCEPT, HeaderValue::from_static("application/json"))
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        if !response.status().is_success() {
            return Err(format!(
                "Manifest fetch failed (HTTP {})",
                response.status().as_u16()
            ));
        }

        response
            .json::<serde_json::Value>()
            .await
            .map_err(|_| "Invalid manifest payload".to_string())
    }

    fn parse_leaderboard_entry(item: &serde_json::Value) -> Option<LeaderboardEntry> {
        let username = item
            .get("username")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let first = item
            .get("first_name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        let last = item
            .get("last_name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        let full_name = format!("{} {}", first, last).trim().to_string();
        let name = if full_name.is_empty() {
            username.clone()
        } else {
            full_name
        };

        let uid = item
            .get("profile")
            .and_then(|p| p.get("uid"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        let avatar = item
            .get("profile")
            .and_then(|p| p.get("avatar"))
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .map(|s| s.to_string());

        let rank = item.get("rank").and_then(|v| v.as_i64())?;
        let current_points = item
            .get("current_points")
            .and_then(|v| v.as_i64())
            .unwrap_or(0);

        Some(LeaderboardEntry {
            username,
            name,
            uid,
            avatar,
            rank,
            current_points,
        })
    }

    pub async fn fetch_newton_leaderboard(
        &self,
        access_token: &str,
        batch_hash: &str,
        period: &str,
        start_timestamp: Option<i64>,
        end_timestamp: Option<i64>,
        limit: u32,
        offset: u32,
    ) -> Result<LeaderboardPage, String> {
        let headers = Self::bearer_headers(access_token)?;
        let start_str = start_timestamp.map(|v| v.to_string()).unwrap_or_default();
        let end_str = end_timestamp.map(|v| v.to_string()).unwrap_or_default();

        let url = format!(
            "{}/api/v2/course/h/{}/leaderboard/?end_timestamp={}&filter_user_college=false&leaderboard_period={}&limit={}&offset={}&start_timestamp={}",
            NEWTON_BASE_URL, batch_hash, end_str, period, limit, offset, start_str
        );

        let response = self
            .http
            .get(url)
            .headers(headers)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        if response.status().as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }
        if !response.status().is_success() {
            return Err(format!(
                "Leaderboard fetch failed (HTTP {})",
                response.status().as_u16()
            ));
        }

        let data: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "Invalid leaderboard payload".to_string())?;

        let count = data.get("count").and_then(|v| v.as_i64()).unwrap_or(0);
        let has_next = data
            .get("next")
            .and_then(|v| v.as_str())
            .map(|s| !s.is_empty())
            .unwrap_or(false);

        let results = data
            .get("results")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(Self::parse_leaderboard_entry)
                    .collect()
            })
            .unwrap_or_default();

        let user_data = data
            .get("user_data")
            .and_then(Self::parse_leaderboard_entry);

        Ok(LeaderboardPage {
            count,
            has_next,
            results,
            user_data,
        })
    }

    pub async fn fetch_subject_stats(
        &self,
        access_token: &str,
        subject_hashes: &[String],
    ) -> Result<Vec<SubjectAttendanceStat>, String> {
        let mut handles = Vec::with_capacity(subject_hashes.len());

        for hash in subject_hashes {
            let http = self.http.clone();
            let token = access_token.to_string();
            let subject_hash = hash.clone();

            handles.push(tokio::spawn(async move {
                let headers = Self::bearer_headers(&token)?;
                let url = format!(
                    "{}/api/v2/course/h/{}/self_performance/?metrics=lectures",
                    NEWTON_BASE_URL, subject_hash
                );
                let res = http
                    .get(url)
                    .headers(headers)
                    .send()
                    .await
                    .map_err(|_| "Network error".to_string())?;

                if res.status().as_u16() == 401 {
                    return Err("UNAUTHORIZED".to_string());
                }
                if res.status().as_u16() == 404 {
                    return Ok(None);
                }
                if !res.status().is_success() {
                    return Ok(Some(SubjectAttendanceStat {
                        hash: subject_hash,
                        attended: 0,
                        held: 0,
                    }));
                }

                let data: serde_json::Value = res.json().await.unwrap_or_default();
                let attended = data
                    .get("total_lectures_attended")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                let held = data
                    .get("total_lectures")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);

                Ok(Some(SubjectAttendanceStat {
                    hash: subject_hash,
                    attended,
                    held,
                }))
            }));
        }

        let mut stats = Vec::new();
        let mut last_network_err: Option<String> = None;
        for handle in handles {
            match handle.await {
                Ok(Ok(Some(stat))) => stats.push(stat),
                Ok(Ok(None)) => {}
                Ok(Err(err)) if err == "UNAUTHORIZED" => return Err(err),
                Ok(Err(err)) => last_network_err = Some(err),
                _ => {}
            }
        }

        if stats.is_empty() && !subject_hashes.is_empty() {
            if let Some(err) = last_network_err {
                return Err(err);
            }
        }

        Ok(stats)
    }

    async fn execute_login(&self, payload: serde_json::Value) -> Result<AuthSession, String> {
        let response = self
            .http
            .post(format!("{}/api/v1/user/login/", NEWTON_BASE_URL))
            .headers(self.base_headers())
            .json(&payload)
            .send()
            .await
            .map_err(|_| "Network error".to_string())?;

        let status = response.status();
        let body = response
            .json::<NewtonLoginResponse>()
            .await
            .map_err(|_| format!("Unexpected server response (HTTP {})", status.as_u16()))?;

        if !status.is_success() {
            let reason = body
                .message
                .or(body.detail)
                .unwrap_or_else(|| format!("Login failed (HTTP {})", status.as_u16()));
            return Err(reason);
        }

        let access_token = body
            .access_token
            .ok_or_else(|| "No authentication token received".to_string())?;

        self.hydrate_session(
            access_token,
            body.refresh_token,
            body.name,
            body.email,
            body.phone,
        )
        .await
    }
}

fn decode_percent(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn parse_content_disposition_filename(header_val: &str) -> Option<String> {
    let mut fallback: Option<String> = None;
    for part in header_val.split(';') {
        let trimmed = part.trim();
        let lower = trimmed.to_ascii_lowercase();
        if let Some(rest) = lower.strip_prefix("filename*=") {
            let value = &trimmed[trimmed.len() - rest.len()..];
            let cleaned = value
                .strip_prefix("UTF-8''")
                .or_else(|| value.strip_prefix("utf-8''"))
                .unwrap_or(value)
                .trim_matches('"');
            let decoded = decode_percent(cleaned);
            if !decoded.trim().is_empty() {
                return Some(decoded);
            }
        } else if let Some(rest) = lower.strip_prefix("filename=") {
            let value = &trimmed[trimmed.len() - rest.len()..];
            let cleaned = value.trim_matches('"').trim();
            if !cleaned.is_empty() {
                fallback = Some(cleaned.to_string());
            }
        }
    }
    fallback
}

fn sanitize_filename(raw: &str) -> String {
    let mut cleaned: String = raw
        .chars()
        .filter(|c| !c.is_control())
        .map(|c| match c {
            '/' | '\\' | ':' => '_',
            other => other,
        })
        .collect();
    cleaned = cleaned.trim().trim_start_matches('.').trim().to_string();
    if cleaned.is_empty() {
        "lecture-asset".to_string()
    } else {
        cleaned
    }
}

fn split_stem_and_ext(name: &str) -> (&str, Option<&str>) {
    if let Some(dot) = name.rfind('.') {
        let stem = &name[..dot];
        let ext = &name[dot + 1..];
        if !stem.is_empty()
            && !ext.is_empty()
            && ext.len() <= 10
            && ext.bytes().all(|b| b.is_ascii_alphanumeric())
        {
            return (stem, Some(ext));
        }
    }
    (name, None)
}

fn truncate_filename(name: &str, max_bytes: usize) -> String {
    if name.len() <= max_bytes {
        return name.to_string();
    }
    let (stem, ext) = split_stem_and_ext(name);
    let suffix = ext.map(|e| format!(".{}", e)).unwrap_or_default();
    let budget = max_bytes.saturating_sub(suffix.len()).max(1);
    let mut end = 0;
    for (idx, ch) in stem.char_indices() {
        if idx + ch.len_utf8() > budget {
            break;
        }
        end = idx + ch.len_utf8();
    }
    let truncated = stem[..end].trim_end();
    if truncated.is_empty() {
        format!("lecture-asset{}", suffix)
    } else {
        format!("{}{}", truncated, suffix)
    }
}

fn create_unique_file(dir: &Path, filename: &str) -> Result<(PathBuf, File), String> {
    let (stem, ext) = split_stem_and_ext(filename);
    let ext_suffix = ext.map(|e| format!(".{}", e)).unwrap_or_default();

    for idx in 0..=9999 {
        let candidate_name = if idx == 0 {
            filename.to_string()
        } else {
            format!("{} ({}){}", stem, idx, ext_suffix)
        };
        let path = dir.join(candidate_name);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(file) => return Ok((path, file)),
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(format!("Failed to create file in Downloads: {}", err)),
        }
    }

    Err("Could not allocate a unique filename in Downloads".to_string())
}

pub fn parse_newton_cookies(content: &str) -> Result<(String, Option<String>), String> {
    let mut best_access: Option<(bool, i64, u8, String)> = None;
    let mut best_refresh: Option<(bool, i64, u8, String)> = None;

    for raw_line in content.lines() {
        let mut line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(stripped) = line.strip_prefix("#HttpOnly_") {
            line = stripped.trim_start();
        } else if line.starts_with('#') {
            continue;
        }

        let parts: Vec<&str> = line.split('\t').collect();
        if parts.len() < 7 {
            continue;
        }

        let domain = parts[0].trim().to_ascii_lowercase();
        let clean_domain = domain.trim_start_matches('.');
        if clean_domain != "newtonschool.co" && !clean_domain.ends_with(".newtonschool.co") {
            continue;
        }

        let domain_rank: u8 = if clean_domain == "my.newtonschool.co" {
            2
        } else if clean_domain == "newtonschool.co" {
            1
        } else {
            0
        };

        let expires: i64 = parts[4].trim().parse().unwrap_or(0);
        let now_secs = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        let is_unexpired = expires == 0 || expires > now_secs;

        let name = parts[5].trim();
        let raw_val = parts[6..].join("\t");
        let val = decode_percent(raw_val.trim()).trim_matches('"').to_string();
        if val.is_empty() {
            continue;
        }

        let candidate = (is_unexpired, expires, domain_rank, val);
        if name == "access_token_ns_student_web" {
            let replace = best_access
                .as_ref()
                .map(|cur| (candidate.0, candidate.2, candidate.1) > (cur.0, cur.2, cur.1))
                .unwrap_or(true);
            if replace {
                best_access = Some(candidate);
            }
        } else if name == "refresh_token_ns_student_web" {
            let replace = best_refresh
                .as_ref()
                .map(|cur| (candidate.0, candidate.2, candidate.1) > (cur.0, cur.2, cur.1))
                .unwrap_or(true);
            if replace {
                best_refresh = Some(candidate);
            }
        }
    }

    let access_token = best_access
        .map(|(_, _, _, v)| v)
        .ok_or_else(|| {
            "No Newton access token (access_token_ns_student_web) found in cookies file"
                .to_string()
        })?;
    let refresh_token = best_refresh.map(|(_, _, _, v)| v);

    Ok((access_token, refresh_token))
}

#[cfg(test)]
mod tests {
    use super::parse_newton_cookies;

    #[test]
    fn parses_netscape_cookies_with_httponly_and_domain_filtering() {
        let sample = "\
# Netscape HTTP Cookie File
.example.com\tTRUE\t/\tTRUE\t2500000000\taccess_token_ns_student_web\twrong_domain
.newtonschool.co\tTRUE\t/\tTRUE\t1000\taccess_token_ns_student_web\texpired_token
#HttpOnly_.newtonschool.co\tTRUE\t/\tTRUE\t2500000000\taccess_token_ns_student_web\tvalid_shared
my.newtonschool.co\tFALSE\t/\tTRUE\t2500000000\taccess_token_ns_student_web\t%22valid_my%22
#HttpOnly_my.newtonschool.co\tFALSE\t/\tTRUE\t0\trefresh_token_ns_student_web\tvalid_refresh
";
        let (access, refresh) = parse_newton_cookies(sample).expect("should parse cookies");
        assert_eq!(access, "valid_my");
        assert_eq!(refresh.as_deref(), Some("valid_refresh"));
    }

    #[test]
    fn errors_when_access_token_is_missing() {
        let sample = ".example.com\tTRUE\t/\tTRUE\t2500000000\tfoo\tbar\n";
        assert!(parse_newton_cookies(sample).is_err());
    }

    #[test]
    fn maps_question_types_to_playground_slugs() {
        use super::NewtonClient;
        assert_eq!(NewtonClient::playground_slug_for_question_type(1), Some("markup"));
        assert_eq!(NewtonClient::playground_slug_for_question_type(3), Some("code"));
        assert_eq!(NewtonClient::playground_slug_for_question_type(10), Some("code"));
        assert_eq!(NewtonClient::playground_slug_for_question_type(13), Some("database"));
        assert_eq!(NewtonClient::playground_slug_for_question_type(18), Some("system-design"));
        assert_eq!(NewtonClient::playground_slug_for_question_type(999), None);
    }

    #[test]
    fn validates_safe_path_segments() {
        use super::NewtonClient;
        assert!(NewtonClient::is_safe_segment("ejkqa5xkw7a2"));
        assert!(NewtonClient::is_safe_segment("system-design"));
        assert!(!NewtonClient::is_safe_segment(""));
        assert!(!NewtonClient::is_safe_segment("../admin"));
        assert!(!NewtonClient::is_safe_segment("a/b"));
    }

    #[test]
    fn parses_assessment_choices_skipping_empty_slots() {
        use super::NewtonClient;
        let mcq = serde_json::json!({
            "choice_A_text": "apple",
            "choice_A_image": null,
            "choice_B_text": "",
            "choice_B_image": "https://cdn.example.com/b.png",
            "choice_C_text": "cherry",
            "choice_D_text": "   ",
            "choice_E_text": ""
        });
        let choices = NewtonClient::parse_assessment_choices(&mcq);
        assert_eq!(choices.len(), 3);
        assert_eq!(choices[0].value, "A");
        assert_eq!(choices[0].index, 1);
        assert_eq!(choices[1].value, "B");
        assert_eq!(choices[1].index, 2);
        assert_eq!(choices[1].image.as_deref(), Some("https://cdn.example.com/b.png"));
        assert_eq!(choices[2].value, "C");
        assert_eq!(choices[2].index, 3);
    }

    #[test]
    fn encodes_marked_for_review_as_wire_strings() {
        use super::NewtonClient;
        assert_eq!(NewtonClient::marked_for_review_wire_value(true), "1");
        assert_eq!(NewtonClient::marked_for_review_wire_value(false), "0");
    }

    #[test]
    fn extracts_correct_puzzle_answer_field() {
        use super::NewtonClient;
        let mcq = serde_json::json!({
            "correct_puzzle_answer": "116"
        });
        assert_eq!(NewtonClient::extract_correct_answer(&mcq).as_deref(), Some("116"));
    }

    #[test]
    fn parses_match_columns_and_key_value_mappings() {
        use super::NewtonClient;
        let mcq = serde_json::json!({
            "match_the_columns": {
                "left_items": [
                    { "identifier": "RAM", "text": "Random Access Memory" },
                    { "identifier": "SSD", "text": "Solid-state drive" }
                ],
                "right_items": [
                    { "text": "Volatile" },
                    { "text": "Non-volatile" }
                ]
            },
            "key_value_correct_answer_mappings": [
                { "name": "RAM", "display_text": "Random Access Memory", "correct_answer": "Volatile" },
                { "name": "SSD", "display_text": null, "correct_answer": "Non-volatile" }
            ]
        });
        let mtc = NewtonClient::parse_match_the_columns(&mcq).expect("match data");
        assert_eq!(mtc.left_items.len(), 2);
        assert_eq!(mtc.right_items.len(), 2);
        let kvs = NewtonClient::parse_key_value_mappings(&mcq);
        assert_eq!(kvs.len(), 2);
        assert_eq!(kvs[0].name, "RAM");
        assert_eq!(kvs[0].correct_answer.as_deref(), Some("Volatile"));
        assert_eq!(kvs[1].display_text, None);
    }
}
