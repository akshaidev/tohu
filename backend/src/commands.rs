use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};
use url::Url;

use crate::models::{
    AssessmentItem, AssignmentItem, AuthSession, BatchPerformanceMetrics, ContestItem, DegreeBatch,
    LectureItem,
};
use crate::newton_client::NewtonClient;
use crate::recaptcha_bridge::{close_hidden_window, ensure_hidden_window, execute_recaptcha};
use crate::sso_window::{open_newton_sso, SsoState};

fn normalize_indian_phone(raw: &str) -> Result<String, String> {
    let digits: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.len() < 10 {
        return Err("Enter a valid 10-digit mobile number".to_string());
    }
    let last_ten = &digits[digits.len() - 10..];
    Ok(format!("+91{}", last_ten))
}

#[tauri::command]
pub fn warm_recaptcha(app: AppHandle) -> Result<(), String> {
    ensure_hidden_window(&app)
}

#[tauri::command]
pub fn clear_newton_session(app: AppHandle) {
    app.state::<SsoState>().mark_clear_needed();
}

#[tauri::command]
pub async fn send_phone_otp(
    app: AppHandle,
    client: State<'_, NewtonClient>,
    phone: String,
) -> Result<String, String> {
    let formatted_phone = normalize_indian_phone(&phone)?;
    let recaptcha_token = execute_recaptcha(&app).await?;
    client.send_otp(&formatted_phone, &recaptcha_token).await
}

#[tauri::command]
pub async fn verify_phone_otp(
    app: AppHandle,
    client: State<'_, NewtonClient>,
    phone: String,
    otp: String,
) -> Result<AuthSession, String> {
    let formatted_phone = normalize_indian_phone(&phone)?;
    let session = client.login_with_otp(&formatted_phone, &otp).await?;
    close_hidden_window(&app);
    Ok(session)
}

#[tauri::command]
pub async fn login_with_email(
    app: AppHandle,
    client: State<'_, NewtonClient>,
    email: String,
    password: String,
) -> Result<AuthSession, String> {
    let session = client.login_with_email(&email, &password).await?;
    close_hidden_window(&app);
    Ok(session)
}

#[tauri::command]
pub async fn forgot_password(
    client: State<'_, NewtonClient>,
    email: String,
) -> Result<String, String> {
    client.forgot_password(&email).await
}

#[tauri::command]
pub fn open_newton_login(app: AppHandle) -> Result<(), String> {
    open_newton_sso(&app)
}

#[tauri::command]
pub async fn verify_stored_session(
    app: AppHandle,
    client: State<'_, NewtonClient>,
    access_token: String,
    refresh_token: Option<String>,
) -> Result<AuthSession, String> {
    match client
        .hydrate_session(access_token, refresh_token, None, None, None)
        .await
    {
        Ok(session) => Ok(session),
        Err(err) => {
            if err == "UNAUTHORIZED" {
                app.state::<SsoState>().mark_clear_needed();
                let _ = ensure_hidden_window(&app);
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn fetch_degree_batches(
    client: State<'_, NewtonClient>,
    access_token: String,
) -> Result<Vec<DegreeBatch>, String> {
    client.fetch_degree_batches(&access_token).await
}

#[tauri::command]
pub async fn fetch_batch_performance(
    client: State<'_, NewtonClient>,
    access_token: String,
    batch_hash: String,
) -> Result<BatchPerformanceMetrics, String> {
    client
        .fetch_batch_performance(&access_token, &batch_hash)
        .await
}

#[tauri::command]
pub async fn fetch_all_lectures(
    client: State<'_, NewtonClient>,
    access_token: String,
    batch_hash: String,
) -> Result<Vec<LectureItem>, String> {
    client.fetch_all_lectures(&access_token, &batch_hash).await
}

#[tauri::command]
pub async fn fetch_assignments(
    client: State<'_, NewtonClient>,
    access_token: String,
    batch_hash: String,
) -> Result<Vec<AssignmentItem>, String> {
    client.fetch_assignments(&access_token, &batch_hash).await
}

#[tauri::command]
pub async fn fetch_assessments(
    client: State<'_, NewtonClient>,
    access_token: String,
    batch_hash: String,
) -> Result<Vec<AssessmentItem>, String> {
    client.fetch_assessments(&access_token, &batch_hash).await
}

#[tauri::command]
pub async fn fetch_contests(
    client: State<'_, NewtonClient>,
    access_token: String,
    batch_hash: String,
) -> Result<Vec<ContestItem>, String> {
    client.fetch_contests(&access_token, &batch_hash).await
}

#[tauri::command]
pub fn open_assignment_window(
    app: AppHandle,
    course_hash: String,
    assignment_hash: String,
    title: String,
) -> Result<(), String> {
    let label = format!("tohu-assignment-{}", assignment_hash);
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(());
    }

    let url = Url::parse(&format!(
        "https://my.newtonschool.co/course/{}/assignment/{}",
        course_hash, assignment_hash
    ))
    .map_err(|e| e.to_string())?;

    WebviewWindowBuilder::new(&app, label, WebviewUrl::External(url))
        .title(&title)
        .inner_size(1180.0, 780.0)
        .center()
        .resizable(true)
        .build()
        .map_err(|e| format!("Failed to open assignment window: {}", e))?;

    Ok(())
}

#[tauri::command]
pub fn open_quiz_window(
    app: AppHandle,
    course_hash: String,
    assessment_hash: String,
    title: String,
) -> Result<(), String> {
    let label = format!("tohu-quiz-{}", assessment_hash);
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(());
    }

    let url = Url::parse(&format!(
        "https://my.newtonschool.co/course/{}/assessment/{}",
        course_hash, assessment_hash
    ))
    .map_err(|e| e.to_string())?;

    WebviewWindowBuilder::new(&app, label, WebviewUrl::External(url))
        .title(&title)
        .inner_size(1180.0, 780.0)
        .center()
        .resizable(true)
        .build()
        .map_err(|e| format!("Failed to open quiz window: {}", e))?;

    Ok(())
}
