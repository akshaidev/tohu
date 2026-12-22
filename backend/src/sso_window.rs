use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use url::Url;

use crate::config::NEWTON_LOGIN_URL;
use crate::newton_client::NewtonClient;
use crate::recaptcha_bridge::close_hidden_window;

pub const SSO_WINDOW_LABEL: &str = "tohu-newton-sso";

fn sso_capture_script() -> &'static str {
    r#"
    (function() {
      if (window.__tohuSsoWatcher) return;
      window.__tohuSsoWatcher = true;
      let dispatched = false;

      function readCookie(name) {
        const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
        return match ? decodeURIComponent(match[1]) : null;
      }

      function scan() {
        if (dispatched) return;
        try {
          const token =
            localStorage.getItem('access_token_ns_student_web') ||
            readCookie('access_token_ns_student_web');
          if (token && token.length > 10) {
            dispatched = true;
            const refresh =
              localStorage.getItem('refresh_token_ns_student_web') ||
              readCookie('refresh_token_ns_student_web') ||
              '';
            window.location.href =
              'tohu-ipc://sso?access_token=' +
              encodeURIComponent(token) +
              '&refresh_token=' +
              encodeURIComponent(refresh);
          }
        } catch (_) {}
      }

      setInterval(scan, 400);
      scan();
    })();
    "#
}

pub fn open_newton_sso(app: &AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(SSO_WINDOW_LABEL) {
        let _ = existing.set_focus();
        return Ok(());
    }

    let url = Url::parse(NEWTON_LOGIN_URL).map_err(|e| e.to_string())?;
    let handle = app.clone();

    WebviewWindowBuilder::new(app, SSO_WINDOW_LABEL, WebviewUrl::External(url))
        .title("Sign in with Newton")
        .inner_size(520.0, 720.0)
        .center()
        .resizable(true)
        .initialization_script(sso_capture_script())
        .on_navigation(move |nav_url| {
            if nav_url.scheme() != "tohu-ipc" {
                return true;
            }
            if nav_url.host_str() == Some("sso") {
                let mut access_token = None;
                let mut refresh_token = None;
                for (k, v) in nav_url.query_pairs() {
                    if k == "access_token" && !v.is_empty() {
                        access_token = Some(v.into_owned());
                    } else if k == "refresh_token" && !v.is_empty() {
                        refresh_token = Some(v.into_owned());
                    }
                }

                if let Some(token) = access_token {
                    let app_clone = handle.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Some(win) = app_clone.get_webview_window(SSO_WINDOW_LABEL) {
                            let _ = win.close();
                        }
                        close_hidden_window(&app_clone);
                        let client = app_clone.state::<NewtonClient>();
                        match client
                            .hydrate_session(token, refresh_token, None, None, None)
                            .await
                        {
                            Ok(session) => {
                                let _ = app_clone.emit("tohu:sso-success", session);
                            }
                            Err(err) => {
                                let _ = app_clone.emit("tohu:sso-error", err);
                            }
                        }
                    });
                }
            }
            false
        })
        .build()
        .map_err(|e| format!("Failed to open Newton sign-in window: {}", e))?;

    Ok(())
}
