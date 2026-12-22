use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE, ORIGIN, REFERER, USER_AGENT as UA_HEADER};
use reqwest::Client;
use serde_json::json;

use crate::config::{NEWTON_BASE_URL, NEWTON_CLIENT_ID, NEWTON_CLIENT_SECRET, NEWTON_LOGIN_URL, USER_AGENT};
use crate::models::{AuthSession, NewtonLoginResponse, NewtonMeResponse, NewtonMessageResponse};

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
        headers.insert(ACCEPT, HeaderValue::from_static("application/json, text/plain, */*"));
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert("client-id", HeaderValue::from_static(NEWTON_CLIENT_ID));
        headers.insert("client-secret", HeaderValue::from_static(NEWTON_CLIENT_SECRET));
        headers.insert(ORIGIN, HeaderValue::from_static(NEWTON_BASE_URL));
        headers.insert(REFERER, HeaderValue::from_static(NEWTON_LOGIN_URL));
        headers.insert("sec-fetch-dest", HeaderValue::from_static("empty"));
        headers.insert("sec-fetch-mode", HeaderValue::from_static("cors"));
        headers.insert("sec-fetch-site", HeaderValue::from_static("same-origin"));
        headers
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

        Ok(body.message.unwrap_or_else(|| "OTP has been sent".to_string()))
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

    pub async fn login_with_email(&self, email: &str, password: &str) -> Result<AuthSession, String> {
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

        Ok(body
            .message
            .unwrap_or_else(|| "A mail has been sent to your email to reset password".to_string()))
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

        if response.status().as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }

        let me = if response.status().is_success() {
            response.json::<NewtonMeResponse>().await.ok()
        } else {
            None
        };

        let uid = me.as_ref().and_then(|m| {
            m.uid.as_ref().map(|v| match v {
                serde_json::Value::String(s) => s.clone(),
                other => other.to_string(),
            })
        });

        let official_name = me
            .as_ref()
            .and_then(|m| {
                let parts: Vec<&str> = [m.first_name.as_deref(), m.last_name.as_deref()]
                    .into_iter()
                    .flatten()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .collect();
                if !parts.is_empty() {
                    Some(parts.join(" "))
                } else {
                    m.username.clone()
                }
            })
            .or(fallback_name)
            .unwrap_or_else(|| "Student".to_string());

        let email = me.as_ref().and_then(|m| m.email.clone()).or(fallback_email);
        let phone = me.as_ref().and_then(|m| m.phone.clone()).or(fallback_phone);
        let avatar = me.as_ref().and_then(|m| m.avatar.clone());

        Ok(AuthSession {
            access_token,
            refresh_token,
            uid,
            name: official_name,
            email,
            phone,
            avatar,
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

        self.hydrate_session(access_token, body.refresh_token, body.name, body.email, body.phone)
            .await
    }
}
