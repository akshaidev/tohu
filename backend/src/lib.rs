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
            commands::verify_stored_session,
            commands::fetch_degree_batches,
            commands::fetch_batch_performance,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tohu");
}
