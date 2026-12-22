use reqwest::header::{
    HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE, ORIGIN, REFERER,
    USER_AGENT as UA_HEADER,
};
use reqwest::Client;
use serde_json::json;

use crate::config::{
    NEWTON_BASE_URL, NEWTON_CLIENT_ID, NEWTON_CLIENT_SECRET, NEWTON_LOGIN_URL, USER_AGENT,
};
use crate::models::{
    AcademicMetric, AuthSession, BatchPerformanceMetrics, DegreeBatch, NewtonLoginResponse,
    NewtonMeResponse, NewtonMessageResponse, SubjectStub,
};

pub struct NewtonClient {
    http: Client,
}

impl NewtonClient {
    pub fn new() -> Self {
        let http = Client::builder()
            .cookie_store(true)
            .build()
            .expect("failed to initialize http client");
        Self { http }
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
            .map_err(|e| format!("Network error: {}", e))?;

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
            .map_err(|e| format!("Network error: {}", e))?;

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
            .map_err(|e| format!("Network error: {}", e))?;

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
            .map_err(|e| format!("Network error: {}", e))?;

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
            .map_err(|e| format!("Invalid course payload: {}", e))?;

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
            .map_err(|e| format!("Network error: {}", e))?;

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
            .map_err(|e| format!("Invalid performance payload: {}", e))?;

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

    async fn execute_login(&self, payload: serde_json::Value) -> Result<AuthSession, String> {
        let response = self
            .http
            .post(format!("{}/api/v1/user/login/", NEWTON_BASE_URL))
            .headers(self.base_headers())
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Network error: {}", e))?;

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
