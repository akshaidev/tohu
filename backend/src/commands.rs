use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};
use url::Url;

use crate::models::{
    AssessmentDetailResponse, AssessmentItem, AssignmentDetailResponse, AssignmentItem,
    AuthSession, BatchPerformanceMetrics, CodeRunRequest, CodeRunResult, CodingLatestSubmission,
    CodingPlaygroundDetail, CodingSavePayload, CodingSaveResult, CodingSubmissionDetail,
    CodingSubmissionSummary, ContestItem, CreateSupportRequestPayload, DegreeBatch,
    LeaderboardPage, LectureItem, LectureSlotItem, LectureVideoRecording, ResolvedPlayground,
    SheetTimetablePayload, SubjectAttendanceStat, SupportCategory, SupportRequestComment,
    SupportRequestContestRef, SupportRequestCourseRef, SupportRequestDetail,
    SupportRequestSummary, UploadedSupportFile,
};
use crate::newton_client::{parse_newton_cookies, NewtonClient};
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
pub fn clear_newton_session(app: AppHandle, client: State<'_, NewtonClient>) {
    client.clear_tokens();
    app.state::<SsoState>().mark_clear_needed();
    for (label, window) in app.webview_windows() {
        if label.starts_with("tohu-assignment-")
            || label.starts_with("tohu-playground-")
            || label.starts_with("tohu-quiz-")
            || label.starts_with("tohu-lecture-")
            || label.starts_with("tohu-live-")
            || label.starts_with("tohu-requests-")
        {
            let _ = window.close();
        }
    }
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

fn resolve_cookie_file_path(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    let unquoted = trimmed
        .strip_prefix('"')
        .and_then(|s| s.strip_suffix('"'))
        .or_else(|| trimmed.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')))
        .unwrap_or(trimmed)
        .trim();

    if unquoted.is_empty() {
        return Err("Enter a path to your cookies.txt file".to_string());
    }

    if let Some(rest) = unquoted.strip_prefix("~/") {
        let home = std::env::var_os("HOME")
            .ok_or_else(|| "Could not resolve home directory".to_string())?;
        return Ok(PathBuf::from(home).join(rest));
    }

    Ok(PathBuf::from(unquoted))
}

#[tauri::command]
pub async fn login_with_cookies_file(
    app: AppHandle,
    client: State<'_, NewtonClient>,
    file_path: String,
) -> Result<AuthSession, String> {
    let path = resolve_cookie_file_path(&file_path)?;
    let metadata = fs::metadata(&path)
        .map_err(|_| format!("Could not find cookies file: {}", path.display()))?;
    if !metadata.is_file() {
        return Err("Provided path is not a file".to_string());
    }
    if metadata.len() > 5 * 1024 * 1024 {
        return Err("Cookies file is too large (max 5 MB)".to_string());
    }

    let raw_bytes = fs::read(&path)
        .map_err(|e| format!("Failed to read cookies file: {}", e))?;
    let content = String::from_utf8_lossy(&raw_bytes);
    let (access_token, refresh_token) = parse_newton_cookies(&content)?;

    match client
        .hydrate_session(access_token, refresh_token, None, None, None)
        .await
    {
        Ok(session) => {
            close_hidden_window(&app);
            Ok(session)
        }
        Err(err) if err == "UNAUTHORIZED" => Err(
            "Imported cookies are expired or invalid. Export a fresh cookies.txt from my.newtonschool.co."
                .to_string(),
        ),
        Err(err) => Err(err),
    }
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
pub async fn fetch_course_lecture_recordings(
    client: State<'_, NewtonClient>,
    access_token: String,
    course_hash: String,
) -> Result<HashMap<String, Vec<LectureVideoRecording>>, String> {
    client
        .fetch_course_lecture_recordings(&access_token, &course_hash)
        .await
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
pub async fn fetch_assignment_details(
    client: State<'_, NewtonClient>,
    access_token: String,
    course_hash: String,
    assignment_hash: String,
) -> Result<AssignmentDetailResponse, String> {
    client
        .fetch_assignment_details(&access_token, &course_hash, &assignment_hash)
        .await
}

#[tauri::command]
pub async fn resolve_assignment_question_playground(
    client: State<'_, NewtonClient>,
    access_token: String,
    course_hash: String,
    assignment_hash: String,
    question_hash: String,
) -> Result<ResolvedPlayground, String> {
    client
        .resolve_question_playground(&access_token, &course_hash, &assignment_hash, &question_hash)
        .await
}

#[tauri::command]
pub fn open_playground_popup(
    app: AppHandle,
    client: State<'_, NewtonClient>,
    playground_hash: String,
    url: String,
    title: String,
) -> Result<(), String> {
    if !url.starts_with("https://my.newtonschool.co/playground/") {
        return Err("Only Newton School playground links can be opened.".to_string());
    }
    if playground_hash.is_empty()
        || !playground_hash
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("Invalid playground identifier".to_string());
    }
    open_newton_portal_window(
        &app,
        &client,
        format!("tohu-playground-{}", playground_hash),
        &url,
        &title,
    )
}

#[tauri::command]
pub async fn fetch_coding_playground(
    client: State<'_, NewtonClient>,
    access_token: String,
    playground_hash: String,
) -> Result<CodingPlaygroundDetail, String> {
    client
        .fetch_coding_playground(&access_token, &playground_hash)
        .await
}

#[tauri::command]
pub async fn save_coding_playground(
    client: State<'_, NewtonClient>,
    access_token: String,
    payload: CodingSavePayload,
) -> Result<CodingSaveResult, String> {
    client.save_coding_playground(&access_token, payload).await
}

#[tauri::command]
pub async fn run_code_judge0(
    client: State<'_, NewtonClient>,
    access_token: String,
    request: CodeRunRequest,
) -> Result<CodeRunResult, String> {
    client.run_code_judge0(&access_token, request).await
}

#[tauri::command]
pub async fn run_expected_output(
    client: State<'_, NewtonClient>,
    access_token: String,
    playground_hash: String,
    stdin: String,
) -> Result<CodeRunResult, String> {
    client
        .run_expected_output(&access_token, &playground_hash, stdin)
        .await
}

#[tauri::command]
pub async fn submit_coding_playground(
    client: State<'_, NewtonClient>,
    access_token: String,
    payload: CodingSavePayload,
) -> Result<CodingSaveResult, String> {
    client
        .submit_coding_playground(&access_token, payload)
        .await
}

#[tauri::command]
pub async fn fetch_latest_coding_submission(
    client: State<'_, NewtonClient>,
    access_token: String,
    playground_hash: String,
    username: String,
) -> Result<CodingLatestSubmission, String> {
    client
        .fetch_latest_coding_submission(&access_token, &playground_hash, &username)
        .await
}

#[tauri::command]
pub async fn fetch_all_coding_submissions(
    client: State<'_, NewtonClient>,
    access_token: String,
    playground_hash: String,
) -> Result<Vec<CodingSubmissionSummary>, String> {
    client
        .fetch_all_coding_submissions(&access_token, &playground_hash)
        .await
}

#[tauri::command]
pub async fn fetch_coding_submission_detail(
    client: State<'_, NewtonClient>,
    access_token: String,
    playground_hash: String,
    submission_hash: String,
) -> Result<CodingSubmissionDetail, String> {
    client
        .fetch_coding_submission_detail(&access_token, &playground_hash, &submission_hash)
        .await
}

#[tauri::command]
pub async fn fetch_coding_solution(
    client: State<'_, NewtonClient>,
    access_token: String,
    playground_hash: String,
) -> Result<serde_json::Value, String> {
    client
        .fetch_coding_solution(&access_token, &playground_hash)
        .await
}

#[tauri::command]
pub async fn unlock_coding_hint(
    client: State<'_, NewtonClient>,
    access_token: String,
    playground_hash: String,
    hint_hash: String,
) -> Result<serde_json::Value, String> {
    client
        .unlock_coding_hint(&access_token, &playground_hash, &hint_hash)
        .await
}

#[tauri::command]
pub async fn open_assignment_question_playground(
    app: AppHandle,
    client: State<'_, NewtonClient>,
    access_token: String,
    course_hash: String,
    assignment_hash: String,
    question_hash: String,
    title: String,
) -> Result<ResolvedPlayground, String> {
    let resolved = client
        .resolve_question_playground(&access_token, &course_hash, &assignment_hash, &question_hash)
        .await?;
    open_newton_portal_window(
        &app,
        &client,
        format!("tohu-playground-{}", resolved.playground_hash),
        &resolved.url,
        &title,
    )?;
    Ok(resolved)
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
pub async fn fetch_assessment_details(
    client: State<'_, NewtonClient>,
    access_token: String,
    course_hash: String,
    assessment_hash: String,
) -> Result<AssessmentDetailResponse, String> {
    client
        .fetch_assessment_details(&access_token, &course_hash, &assessment_hash)
        .await
}

#[tauri::command]
pub async fn save_assessment_answer(
    client: State<'_, NewtonClient>,
    access_token: String,
    course_hash: String,
    assessment_hash: String,
    question_hash: String,
    value: serde_json::Value,
    client_marked_at: i64,
) -> Result<(), String> {
    client
        .save_assessment_answer(
            &access_token,
            &course_hash,
            &assessment_hash,
            &question_hash,
            value,
            client_marked_at,
        )
        .await
}

#[tauri::command]
pub async fn toggle_assessment_review(
    client: State<'_, NewtonClient>,
    access_token: String,
    course_hash: String,
    assessment_hash: String,
    question_hash: String,
    marked_for_review: bool,
) -> Result<(), String> {
    client
        .toggle_assessment_review(
            &access_token,
            &course_hash,
            &assessment_hash,
            &question_hash,
            marked_for_review,
        )
        .await
}

#[tauri::command]
pub async fn submit_assessment(
    client: State<'_, NewtonClient>,
    access_token: String,
    course_hash: String,
    assessment_hash: String,
) -> Result<AssessmentDetailResponse, String> {
    client
        .submit_assessment(&access_token, &course_hash, &assessment_hash)
        .await
}

#[tauri::command]
pub async fn fetch_contests(
    client: State<'_, NewtonClient>,
    access_token: String,
    batch_hash: String,
) -> Result<Vec<ContestItem>, String> {
    client.fetch_contests(&access_token, &batch_hash).await
}

fn portal_auth_init_script(access_token: &str, refresh_token: Option<&str>) -> String {
    let access_json = serde_json::to_string(access_token).unwrap_or_else(|_| "\"\"".to_string());
    let refresh_json = match refresh_token {
        Some(r) if !r.is_empty() => {
            serde_json::to_string(r).unwrap_or_else(|_| "null".to_string())
        }
        _ => "null".to_string(),
    };

    format!(
        r#"
        (function() {{
          try {{
            const access = {access_json};
            const refresh = {refresh_json};
            const maxAge = 15552000;
            if (access) {{
              localStorage.setItem('access_token_ns_student_web', access);
              document.cookie = 'access_token_ns_student_web=' + encodeURIComponent(access) + '; path=/; max-age=' + maxAge + '; Secure; SameSite=Lax';
              document.cookie = 'access_token_ns_student_web=' + encodeURIComponent(access) + '; path=/; domain=.newtonschool.co; max-age=' + maxAge + '; Secure; SameSite=Lax';
            }}
            if (refresh) {{
              localStorage.setItem('refresh_token_ns_student_web', refresh);
              document.cookie = 'refresh_token_ns_student_web=' + encodeURIComponent(refresh) + '; path=/; max-age=' + maxAge + '; Secure; SameSite=Lax';
              document.cookie = 'refresh_token_ns_student_web=' + encodeURIComponent(refresh) + '; path=/; domain=.newtonschool.co; max-age=' + maxAge + '; Secure; SameSite=Lax';
            }}
          }} catch (_) {{}}
        }})();
        "#,
        access_json = access_json,
        refresh_json = refresh_json
    )
}

fn open_newton_portal_window(
    app: &AppHandle,
    client: &NewtonClient,
    label: String,
    target_url: &str,
    title: &str,
) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(());
    }

    let url = Url::parse(target_url).map_err(|e| e.to_string())?;
    let mut builder = WebviewWindowBuilder::new(app, label, WebviewUrl::External(url))
        .title(title)
        .inner_size(1180.0, 780.0)
        .center()
        .resizable(true);

    if let Some((access, refresh)) = client.get_tokens() {
        builder = builder.initialization_script(&portal_auth_init_script(
            &access,
            refresh.as_deref(),
        ));
    }

    builder
        .build()
        .map_err(|e| format!("Failed to open window: {}", e))?;

    Ok(())
}

#[tauri::command]
pub fn open_assignment_window(
    app: AppHandle,
    client: State<'_, NewtonClient>,
    course_hash: String,
    assignment_hash: String,
    title: String,
) -> Result<(), String> {
    let url = format!(
        "https://my.newtonschool.co/course/{}/assignment/{}",
        course_hash, assignment_hash
    );
    open_newton_portal_window(
        &app,
        &client,
        format!("tohu-assignment-{}", assignment_hash),
        &url,
        &title,
    )
}

#[tauri::command]
pub fn open_quiz_window(
    app: AppHandle,
    client: State<'_, NewtonClient>,
    course_hash: String,
    assessment_hash: String,
    title: String,
) -> Result<(), String> {
    let url = format!(
        "https://my.newtonschool.co/course/{}/assessment/{}",
        course_hash, assessment_hash
    );
    open_newton_portal_window(
        &app,
        &client,
        format!("tohu-quiz-{}", assessment_hash),
        &url,
        &title,
    )
}

#[tauri::command]
pub fn open_lecture_window(
    app: AppHandle,
    client: State<'_, NewtonClient>,
    course_hash: String,
    lecture_hash: String,
    title: String,
) -> Result<(), String> {
    let url = format!(
        "https://my.newtonschool.co/course/{}/lecture/{}",
        course_hash, lecture_hash
    );
    open_newton_portal_window(
        &app,
        &client,
        format!("tohu-lecture-{}", lecture_hash),
        &url,
        &title,
    )
}

#[tauri::command]
pub fn open_live_lecture_window(
    app: AppHandle,
    client: State<'_, NewtonClient>,
    lecture_hash: String,
    title: String,
) -> Result<(), String> {
    let url = format!("https://my.newtonschool.co/lecture/{}/live", lecture_hash);
    open_newton_portal_window(
        &app,
        &client,
        format!("tohu-live-{}", lecture_hash),
        &url,
        &title,
    )
}

#[tauri::command]
pub async fn download_lecture_asset(
    client: State<'_, NewtonClient>,
    url: String,
    preferred_name: Option<String>,
) -> Result<String, String> {
    client
        .download_asset(&url, preferred_name.as_deref())
        .await
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|_| "Invalid URL".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only http and https URLs can be opened".to_string());
    }

    Command::new("open")
        .arg(parsed.as_str())
        .spawn()
        .map_err(|e| format!("Failed to open link: {}", e))?;

    Ok(())
}

#[tauri::command]
pub fn reveal_file_in_finder(path: String) -> Result<(), String> {
    let home = std::env::var_os("HOME")
        .ok_or_else(|| "Could not resolve home directory".to_string())?;
    let downloads_dir = PathBuf::from(home)
        .join("Downloads")
        .canonicalize()
        .map_err(|e| format!("Failed to access Downloads folder: {}", e))?;
    let target = PathBuf::from(&path)
        .canonicalize()
        .map_err(|_| "FILE_NOT_FOUND".to_string())?;

    if !target.starts_with(&downloads_dir) {
        return Err("Only downloaded files in Downloads can be revealed".to_string());
    }

    Command::new("open")
        .arg("-R")
        .arg(&target)
        .spawn()
        .map_err(|e| format!("Failed to reveal file in Finder: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn fetch_lecture_slots(
    client: State<'_, NewtonClient>,
    access_token: String,
    batch_hash: String,
    course_hashes: Vec<String>,
    start_timestamp: i64,
    end_timestamp: i64,
) -> Result<Vec<LectureSlotItem>, String> {
    client
        .fetch_lecture_slots(
            &access_token,
            &batch_hash,
            &course_hashes,
            start_timestamp,
            end_timestamp,
        )
        .await
}

#[tauri::command]
pub async fn fetch_sheet_timetable(
    client: State<'_, NewtonClient>,
    campus: String,
    sem: String,
) -> Result<Option<SheetTimetablePayload>, String> {
    client.fetch_sheet_timetable(&campus, &sem).await
}

#[tauri::command]
pub async fn fetch_manifest(client: State<'_, NewtonClient>) -> Result<serde_json::Value, String> {
    client.fetch_manifest().await
}

#[tauri::command]
pub async fn fetch_newton_leaderboard(
    client: State<'_, NewtonClient>,
    access_token: String,
    batch_hash: String,
    period: String,
    start_timestamp: Option<i64>,
    end_timestamp: Option<i64>,
    limit: u32,
    offset: u32,
) -> Result<LeaderboardPage, String> {
    client
        .fetch_newton_leaderboard(
            &access_token,
            &batch_hash,
            &period,
            start_timestamp,
            end_timestamp,
            limit,
            offset,
        )
        .await
}

#[tauri::command]
pub fn open_support_requests_window(
    app: AppHandle,
    client: State<'_, NewtonClient>,
    batch_hash: String,
) -> Result<(), String> {
    let url = format!(
        "https://my.newtonschool.co/course/{}/details?tab=my-requests",
        batch_hash
    );
    open_newton_portal_window(
        &app,
        &client,
        format!("tohu-requests-{}", batch_hash),
        &url,
        "Support & Requests",
    )
}

#[tauri::command]
pub async fn fetch_subject_stats(
    client: State<'_, NewtonClient>,
    access_token: String,
    subject_hashes: Vec<String>,
) -> Result<Vec<SubjectAttendanceStat>, String> {
    client
        .fetch_subject_stats(&access_token, &subject_hashes)
        .await
}

fn decode_percent_header(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((hi << 4) | lo) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[tauri::command]
pub async fn fetch_user_requests(
    client: State<'_, NewtonClient>,
    access_token: String,
    course_hash: String,
) -> Result<Vec<SupportRequestSummary>, String> {
    client
        .fetch_user_requests(&access_token, &course_hash)
        .await
}

#[tauri::command]
pub async fn fetch_user_request_detail(
    client: State<'_, NewtonClient>,
    access_token: String,
    request_hash: String,
) -> Result<SupportRequestDetail, String> {
    client
        .fetch_user_request_detail(&access_token, &request_hash)
        .await
}

#[tauri::command]
pub async fn fetch_learning_courses(
    client: State<'_, NewtonClient>,
    access_token: String,
    course_hash: String,
) -> Result<Vec<SupportRequestCourseRef>, String> {
    client
        .fetch_learning_courses(&access_token, &course_hash)
        .await
}

#[tauri::command]
pub async fn fetch_user_request_contests(
    client: State<'_, NewtonClient>,
    access_token: String,
    course_hash: String,
) -> Result<Vec<SupportRequestContestRef>, String> {
    client
        .fetch_user_request_contests(&access_token, &course_hash)
        .await
}

#[tauri::command]
pub async fn fetch_support_categories(
    client: State<'_, NewtonClient>,
    access_token: String,
) -> Result<Vec<SupportCategory>, String> {
    client.fetch_support_categories(&access_token).await
}

#[tauri::command]
pub async fn upload_support_file(
    client: State<'_, NewtonClient>,
    request: tauri::ipc::Request<'_>,
) -> Result<UploadedSupportFile, String> {
    let headers = request.headers();
    let header_token = headers
        .get("x-access-token")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let access_token = header_token
        .or_else(|| client.get_tokens().map(|(a, _)| a))
        .ok_or_else(|| "UNAUTHORIZED".to_string())?;

    let raw_name = headers
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("document.pdf");
    let file_name = decode_percent_header(raw_name);
    let content_type = headers
        .get("x-content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/pdf")
        .to_string();

    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected raw file bytes for upload.".to_string());
    };

    client
        .upload_user_file(&access_token, &file_name, &content_type, bytes.clone())
        .await
}

#[tauri::command]
pub async fn create_user_request(
    client: State<'_, NewtonClient>,
    access_token: String,
    payload: CreateSupportRequestPayload,
) -> Result<String, String> {
    client.create_user_request(&access_token, payload).await
}

#[tauri::command]
pub async fn post_user_request_comment(
    client: State<'_, NewtonClient>,
    access_token: String,
    request_hash: String,
    comment: String,
    upload_hashes: Vec<String>,
) -> Result<SupportRequestComment, String> {
    client
        .post_user_request_comment(&access_token, &request_hash, &comment, upload_hashes)
        .await
}
