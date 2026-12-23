Good catch—`manifest.json` is served directly from Supabase Storage, not `voidd-dispatcher`. Also, `manifest.json` includes campus events with `suspendClasses: false` (like `Practical & Viva Deadline for Yoga`), which were previously filtered out.

Here are the exact changes:

---

### 1. `backend/src/config.rs`

Add the public manifest URL:

```rust
pub const MANIFEST_URL: &str = "https://gsozllpqfdhvfnbkwwnm.supabase.co/storage/v1/object/public/voidd-public/manifest.json";

```

---

### 2. `backend/src/newton_client.rs`

Import `MANIFEST_URL` from `crate::config` and update `fetch_manifest`:

```rust
    pub async fn fetch_manifest(&self) -> Result<serde_json::Value, String> {
        let response = self
            .http
            .get(MANIFEST_URL)
            .header(ACCEPT, HeaderValue::from_static("application/json"))
            .send()
            .await
            .map_err(|e| format!("Network error: {}", e))?;

        if !response.status().is_success() {
            return Err(format!(
                "Manifest fetch failed (HTTP {})",
                response.status().as_u16()
            ));
        }

        response
            .json::<serde_json::Value>()
            .await
            .map_err(|e| format!("Invalid manifest payload: {}", e))
    }

```

---

### 3. `frontend/src/services/calendar.ts` (optional: show `suspendClasses: false` deadlines too)

If you want deadlines like `Practical & Viva Deadline for Yoga` to appear on the Calendar as well, remove `|| item.suspendClasses === false` from the guard inside `buildHolidayMap`:

```ts
    if (!item?.startDate) continue;

```

Rebuild/restart the Tauri backend and the Calendar will immediately pull all holidays and semester exams (e.g., Christmas on Dec 25, M1 IA2–SnAI IA2 in Dec, Study Holidays in Jan) from Supabase Storage.
