use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::oneshot;
use url::Url;

use crate::config::{NEWTON_LOGIN_URL, RECAPTCHA_SITE_KEY};

pub const RECAPTCHA_WINDOW_LABEL: &str = "tohu-recaptcha-worker";

pub struct RecaptchaBridge {
    pending: Mutex<Option<oneshot::Sender<Result<String, String>>>>,
    page_ready: AtomicBool,
}

impl RecaptchaBridge {
    pub fn new() -> Self {
        Self {
            pending: Mutex::new(None),
            page_ready: AtomicBool::new(false),
        }
    }

    pub fn resolve(&self, result: Result<String, String>) {
        if let Ok(mut guard) = self.pending.lock() {
            if let Some(sender) = guard.take() {
                let _ = sender.send(result);
            }
        }
    }

    pub fn has_pending(&self) -> bool {
        self.pending
            .lock()
            .map(|guard| guard.is_some())
            .unwrap_or(false)
    }

    pub fn set_page_ready(&self, ready: bool) {
        self.page_ready.store(ready, Ordering::SeqCst);
    }

    pub fn is_page_ready(&self) -> bool {
        self.page_ready.load(Ordering::SeqCst)
    }
}

fn init_script() -> String {
    format!(
        r#"
        (function() {{
          const SITE_KEY = '{site_key}';
          function loadScript() {{
            return new Promise((resolve, reject) => {{
              if (window.grecaptcha && typeof window.grecaptcha.execute === 'function') {{
                resolve();
                return;
              }}
              let existing = document.getElementById('tohu-recaptcha-script');
              if (existing) {{
                existing.addEventListener('load', () => resolve(), {{ once: true }});
                existing.addEventListener('error', () => reject(new Error('reCAPTCHA load failed')), {{ once: true }});
                return;
              }}
              const script = document.createElement('script');
              script.id = 'tohu-recaptcha-script';
              script.src = 'https://www.google.com/recaptcha/api.js?render=' + SITE_KEY;
              script.onload = () => resolve();
              script.onerror = () => reject(new Error('Failed to load reCAPTCHA script'));
              (document.head || document.documentElement).appendChild(script);
            }});
          }}

          window.__tohuExecuteRecaptcha = function() {{
            loadScript()
              .then(() => {{
                if (!window.grecaptcha) {{
                  throw new Error('reCAPTCHA unavailable');
                }}
                window.grecaptcha.ready(() => {{
                  window.grecaptcha.execute(SITE_KEY, {{ action: 'submit' }})
                    .then((token) => {{
                      window.location.href = 'tohu-ipc://recaptcha?token=' + encodeURIComponent(token);
                    }})
                    .catch((err) => {{
                      window.location.href = 'tohu-ipc://recaptcha-error?message=' + encodeURIComponent(String(err && err.message || err));
                    }});
                }});
              }})
              .catch((err) => {{
                window.location.href = 'tohu-ipc://recaptcha-error?message=' + encodeURIComponent(String(err && err.message || err));
              }});
          }};
        }})();
        "#,
        site_key = RECAPTCHA_SITE_KEY
    )
}

fn trigger_script() -> &'static str {
    r#"
    (function waitAndRun(attempt) {
      if (typeof window.__tohuExecuteRecaptcha === 'function' && document.readyState !== 'loading') {
        window.__tohuExecuteRecaptcha();
        return;
      }
      if (attempt > 40) {
        window.location.href = 'tohu-ipc://recaptcha-error?message=Timed%20out%20waiting%20for%20Newton%20session';
        return;
      }
      setTimeout(() => waitAndRun(attempt + 1), 150);
    })(0);
    "#
}

pub fn ensure_hidden_window(app: &AppHandle) -> Result<(), String> {
    if app.get_webview_window(RECAPTCHA_WINDOW_LABEL).is_some() {
        return Ok(());
    }

    app.state::<RecaptchaBridge>().set_page_ready(false);

    let url = Url::parse(NEWTON_LOGIN_URL).map_err(|e| e.to_string())?;
    let nav_handle = app.clone();
    let load_handle = app.clone();

    WebviewWindowBuilder::new(app, RECAPTCHA_WINDOW_LABEL, WebviewUrl::External(url))
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .initialization_script(&init_script())
        .on_page_load(move |window, payload| {
            if payload.event() == PageLoadEvent::Finished
                && payload.url().host_str() == Some("my.newtonschool.co")
            {
                let bridge = load_handle.state::<RecaptchaBridge>();
                bridge.set_page_ready(true);
                if bridge.has_pending() {
                    let _ = window.eval(trigger_script());
                }
            }
        })
        .on_navigation(move |nav_url| {
            if nav_url.scheme() != "tohu-ipc" {
                return true;
            }
            let bridge = nav_handle.state::<RecaptchaBridge>();
            match nav_url.host_str() {
                Some("recaptcha") => {
                    let token = nav_url
                        .query_pairs()
                        .find(|(k, _)| k == "token")
                        .map(|(_, v)| v.into_owned());
                    match token {
                        Some(t) if !t.is_empty() => bridge.resolve(Ok(t)),
                        _ => bridge.resolve(Err("Empty reCAPTCHA token".to_string())),
                    }
                }
                Some("recaptcha-error") => {
                    let msg = nav_url
                        .query_pairs()
                        .find(|(k, _)| k == "message")
                        .map(|(_, v)| v.into_owned())
                        .unwrap_or_else(|| "reCAPTCHA execution failed".to_string());
                    bridge.resolve(Err(msg));
                }
                _ => {}
            }
            false
        })
        .build()
        .map_err(|e| format!("Failed to spawn hidden reCAPTCHA window: {}", e))?;

    Ok(())
}

pub fn close_hidden_window(app: &AppHandle) {
    app.state::<RecaptchaBridge>().set_page_ready(false);
    if let Some(win) = app.get_webview_window(RECAPTCHA_WINDOW_LABEL) {
        let _ = win.close();
    }
}

pub async fn execute_recaptcha(app: &AppHandle) -> Result<String, String> {
    ensure_hidden_window(app)?;

    let (tx, rx) = oneshot::channel();
    let ready = {
        let bridge = app.state::<RecaptchaBridge>();
        let mut guard = bridge
            .pending
            .lock()
            .map_err(|_| "Recaptcha lock poisoned".to_string())?;
        *guard = Some(tx);
        bridge.is_page_ready()
    };

    if ready {
        let window = app
            .get_webview_window(RECAPTCHA_WINDOW_LABEL)
            .ok_or_else(|| "Hidden reCAPTCHA window unavailable".to_string())?;
        window
            .eval(trigger_script())
            .map_err(|e| format!("Failed to invoke reCAPTCHA: {}", e))?;
    }

    match tokio::time::timeout(Duration::from_secs(18), rx).await {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err("reCAPTCHA request was cancelled".to_string()),
        Err(_) => Err("reCAPTCHA verification timed out".to_string()),
    }
}
