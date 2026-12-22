use tauri::{AppHandle, Manager, State};

use crate::models::{AuthSession, BatchPerformanceMetrics, DegreeBatch};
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
