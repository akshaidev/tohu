mod commands;
mod config;
mod models;
mod newton_client;
mod recaptcha_bridge;
mod sso_window;

use newton_client::NewtonClient;
use recaptcha_bridge::RecaptchaBridge;
use sso_window::SsoState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(NewtonClient::new())
        .manage(RecaptchaBridge::new())
        .manage(SsoState::new())
        .invoke_handler(tauri::generate_handler![
            commands::warm_recaptcha,
            commands::clear_newton_session,
            commands::send_phone_otp,
            commands::verify_phone_otp,
            commands::login_with_email,
            commands::forgot_password,
            commands::open_newton_login,
            commands::login_with_cookies_file,
            commands::verify_stored_session,
            commands::fetch_degree_batches,
            commands::fetch_batch_performance,
            commands::fetch_all_lectures,
            commands::fetch_course_lecture_recordings,
            commands::fetch_assignments,
            commands::fetch_assignment_details,
            commands::resolve_assignment_question_playground,
            commands::open_assignment_question_playground,
            commands::open_playground_popup,
            commands::fetch_coding_playground,
            commands::save_coding_playground,
            commands::run_code_judge0,
            commands::run_expected_output,
            commands::submit_coding_playground,
            commands::fetch_latest_coding_submission,
            commands::fetch_all_coding_submissions,
            commands::fetch_coding_submission_detail,
            commands::fetch_coding_solution,
            commands::unlock_coding_hint,
            commands::fetch_assessments,
            commands::fetch_assessment_details,
            commands::save_assessment_answer,
            commands::toggle_assessment_review,
            commands::submit_assessment,
            commands::fetch_contests,
            commands::open_assignment_window,
            commands::open_quiz_window,
            commands::open_lecture_window,
            commands::open_live_lecture_window,
            commands::download_lecture_asset,
            commands::open_external_url,
            commands::reveal_file_in_finder,
            commands::fetch_lecture_slots,
            commands::fetch_sheet_timetable,
            commands::fetch_manifest,
            commands::fetch_newton_leaderboard,
            commands::open_support_requests_window,
            commands::fetch_subject_stats,
            commands::fetch_user_requests,
            commands::fetch_user_request_detail,
            commands::fetch_learning_courses,
            commands::fetch_user_request_contests,
            commands::fetch_support_categories,
            commands::upload_support_file,
            commands::create_user_request,
            commands::post_user_request_comment,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tohu");
}
