Yes—`[https://my.newtonschool.co/lecture/](https://my.newtonschool.co/lecture/){lecture_hash}/live` matches `lecture.hash` (`tchhtanvjhmg`) from the `can_join_lecture: true` slot directly.

Here are the 4 small updates to wire **Join Live** to the `/live` URL while keeping **Open Lecture** on the regular lecture page.

---

### 1. `backend/src/commands.rs`

Add `open_live_lecture_window` right below `open_lecture_window`:

```rust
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

```

Also add `|| label.starts_with("tohu-live-")` inside `clear_newton_session` so live windows close on sign-out.

---

### 2. `backend/src/lib.rs`

Register `commands::open_live_lecture_window,` inside `tauri::generate_handler![...]`.

---

### 3. `frontend/src/services/bridge.ts`

Add `openLiveLectureWindow`:

```ts
export function openLiveLectureWindow(
  lectureHash: string,
  title: string
): Promise<void> {
  return invoke<void>('open_live_lecture_window', {
    lectureHash,
    title,
  });
}

```

---

### 4. `frontend/src/screens/HomeScreen.tsx`

1. Import `openLiveLectureWindow` from `../services/bridge`.
2. Update the **Join Live** button click handler in the Newton timetable card:

```tsx
                                {slot.can_join_lecture && slot.lecture_hash && (
                                  <button
                                    type="button"
                                    className="tt-join-btn pressable"
                                    onClick={() =>
                                      openLiveLectureWindow(
                                        slot.lecture_hash!,
                                        slot.course_name
                                      ).catch(() => {})
                                    }
                                  >
                                    <Radio size={13} />
                                    <span>Join Live</span>
                                  </button>
                                )}

```
