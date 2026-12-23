That works cleanly. Here are the backend commands (`fetch_lecture_slots` for Newton Portal and `fetch_sheet_timetable` for `voidd-dispatcher`) and the updated `HomeScreen.tsx` + `home.css` with the **Newton Portal** / **Google Sheet** toggle, conditional **Join Live**, inline sheet batch selection, and the `"Coming soon to your campus"` fallback.

---

## Backend (`backend/src/`)

### 1. `backend/src/config.rs` (add dispatcher URL)

```rust
pub const VOIDD_DISPATCHER_URL: &str = "https://voidd-dispatcher.onrender.com";

```

### 2. `backend/src/models.rs` (append timetable structs)

```rust
fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LectureSlotItem {
    pub hash: String,
    pub start_timestamp: i64,
    pub end_timestamp: i64,
    pub course_hash: String,
    pub course_name: String,
    pub additional_courses: Vec<String>,
    pub instructor: Option<String>,
    pub room: Option<String>,
    pub is_offline: bool,
    pub can_join_lecture: bool,
    pub lecture_hash: Option<String>,
    pub lecture_title: Option<String>,
    pub status: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SheetTimetableSlot {
    pub id: String,
    pub day: String,
    #[serde(rename = "dayOfWeek")]
    pub day_of_week: Option<i64>,
    #[serde(rename = "startTime")]
    pub start_time: String,
    #[serde(rename = "endTime")]
    pub end_time: String,
    pub subject: String,
    pub room: Option<String>,
    #[serde(default)]
    pub batches: Vec<String>,
    #[serde(rename = "isClass", default = "default_true")]
    pub is_class: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SheetTimetablePayload {
    pub campus: String,
    pub sem: String,
    #[serde(rename = "availableBatches", default)]
    pub available_batches: Vec<String>,
    #[serde(default)]
    pub schedule: Vec<SheetTimetableSlot>,
}

```

### 3. `backend/src/newton_client.rs` (add `fetch_lecture_slots` & `fetch_sheet_timetable`)

Import `VOIDD_DISPATCHER_URL` from `crate::config` and `LectureSlotItem`, `SheetTimetablePayload` from `crate::models`, then add inside `impl NewtonClient`:

```rust
    pub async fn fetch_lecture_slots(
        &self,
        access_token: &str,
        batch_hash: &str,
        course_hashes: &[String],
        start_timestamp: i64,
        end_timestamp: i64,
    ) -> Result<Vec<LectureSlotItem>, String> {
        let headers = Self::bearer_headers(access_token)?;
        let filter_courses = course_hashes.join(",");
        let url = format!(
            "{}/api/v2/course/h/{}/lecture_slot/all/?pagination=false&start_timestamp={}&end_timestamp={}&filter_course_hashes={}",
            NEWTON_BASE_URL, batch_hash, start_timestamp, end_timestamp, filter_courses
        );

        let response = self
            .http
            .get(url)
            .headers(headers)
            .send()
            .await
            .map_err(|e| format!("Network error: {}", e))?;

        if response.status().as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }
        if !response.status().is_success() {
            return Err(format!(
                "Lecture slots fetch failed (HTTP {})",
                response.status().as_u16()
            ));
        }

        let data: serde_json::Value = response
            .json()
            .await
            .map_err(|e| format!("Invalid lecture slots payload: {}", e))?;

        let raw_list = if let Some(arr) = data.as_array() {
            arr.clone()
        } else if let Some(arr) = data.get("results").and_then(|v| v.as_array()) {
            arr.clone()
        } else {
            Vec::new()
        };

        let mut slots: Vec<LectureSlotItem> = raw_list
            .iter()
            .filter_map(|item| {
                let hash = item.get("hash").and_then(|v| v.as_str())?.to_string();
                let start_timestamp = item.get("start_timestamp").and_then(|v| v.as_i64())?;
                let end_timestamp = item.get("end_timestamp").and_then(|v| v.as_i64())?;

                let course = item.get("course");
                let course_hash = course
                    .and_then(|c| c.get("hash").and_then(|v| v.as_str()))
                    .unwrap_or("")
                    .to_string();
                let course_name = course
                    .and_then(|c| {
                        c.get("short_display_name")
                            .or_else(|| c.get("title"))
                            .and_then(|v| v.as_str())
                    })
                    .unwrap_or("Class")
                    .to_string();

                let additional_courses = item
                    .get("additional_courses")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|c| {
                                c.get("short_display_name")
                                    .or_else(|| c.get("title"))
                                    .and_then(|v| v.as_str())
                                    .map(|s| s.to_string())
                            })
                            .collect()
                    })
                    .unwrap_or_default();

                let instructor = item.get("instructor_user").and_then(|u| {
                    let first = u.get("first_name").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let last = u.get("last_name").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let combined = format!("{} {}", first, last).trim().to_string();
                    if combined.is_empty() {
                        u.get("username").and_then(|v| v.as_str()).map(|s| s.to_string())
                    } else {
                        Some(combined)
                    }
                });

                let room = item
                    .get("room")
                    .and_then(|r| r.get("name").and_then(|v| v.as_str()))
                    .map(|s| s.to_string());

                let is_offline = item
                    .get("is_offline_lecture")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);

                let can_join_lecture = item
                    .get("can_join_lecture")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);

                let lecture = item.get("lecture");
                let lecture_hash = lecture
                    .and_then(|l| l.get("hash").and_then(|v| v.as_str()))
                    .map(|s| s.to_string());
                let lecture_title = lecture
                    .and_then(|l| l.get("title").and_then(|v| v.as_str()))
                    .or_else(|| item.get("lecture_title").and_then(|v| v.as_str()))
                    .map(|s| s.to_string());

                let status = item.get("status").and_then(|v| v.as_i64()).unwrap_or(1);

                Some(LectureSlotItem {
                    hash,
                    start_timestamp,
                    end_timestamp,
                    course_hash,
                    course_name,
                    additional_courses,
                    instructor,
                    room,
                    is_offline,
                    can_join_lecture,
                    lecture_hash,
                    lecture_title,
                    status,
                })
            })
            .collect();

        slots.sort_by_key(|s| s.start_timestamp);
        Ok(slots)
    }

    pub async fn fetch_sheet_timetable(
        &self,
        campus: &str,
        sem: &str,
    ) -> Result<Option<SheetTimetablePayload>, String> {
        let url = format!(
            "{}/api/timetable?campus={}&sem={}",
            VOIDD_DISPATCHER_URL, campus, sem
        );

        let response = self
            .http
            .get(url)
            .header(ACCEPT, HeaderValue::from_static("application/json"))
            .send()
            .await
            .map_err(|e| format!("Network error: {}", e))?;

        if response.status().as_u16() == 404 {
            return Ok(None);
        }

        if !response.status().is_success() {
            return Err(format!(
                "Timetable fetch failed (HTTP {})",
                response.status().as_u16()
            ));
        }

        let payload: SheetTimetablePayload = response
            .json()
            .await
            .map_err(|e| format!("Invalid timetable payload: {}", e))?;

        if payload.schedule.is_empty() {
            return Ok(None);
        }

        Ok(Some(payload))
    }

```

### 4. `backend/src/commands.rs` (add commands)

Import `LectureSlotItem` and `SheetTimetablePayload` from `crate::models`, then add:

```rust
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

```

### 5. `backend/src/lib.rs`

Register both commands inside `tauri::generate_handler![...]`:

```rust
commands::fetch_lecture_slots,
commands::fetch_sheet_timetable,

```

---

## Frontend (`frontend/src/`)

### 1. `frontend/src/services/bridge.ts` (append timetable types & invokers)

```ts
export interface LectureSlotItem {
  hash: string;
  start_timestamp: number;
  end_timestamp: number;
  course_hash: string;
  course_name: string;
  additional_courses: string[];
  instructor?: string | null;
  room?: string | null;
  is_offline: boolean;
  can_join_lecture: boolean;
  lecture_hash?: string | null;
  lecture_title?: string | null;
  status: number;
}

export interface SheetTimetableSlot {
  id: string;
  day: string;
  dayOfWeek?: number | null;
  startTime: string;
  endTime: string;
  subject: string;
  room?: string | null;
  batches: string[];
  isClass: boolean;
}

export interface SheetTimetablePayload {
  campus: string;
  sem: string;
  availableBatches: string[];
  schedule: SheetTimetableSlot[];
}

export function fetchLectureSlots(
  accessToken: string,
  batchHash: string,
  courseHashes: string[],
  startTimestamp: number,
  endTimestamp: number
): Promise<LectureSlotItem[]> {
  return invoke<LectureSlotItem[]>('fetch_lecture_slots', {
    accessToken,
    batchHash,
    courseHashes,
    startTimestamp,
    endTimestamp,
  });
}

export function fetchSheetTimetable(
  campus: string,
  sem: string
): Promise<SheetTimetablePayload | null> {
  return invoke<SheetTimetablePayload | null>('fetch_sheet_timetable', {
    campus,
    sem,
  });
}

```

### 2. `frontend/src/screens/HomeScreen.tsx`

1. Update imports from `lucide-react`, `../services/bridge`, and `../services/semester`:

```tsx
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileText,
  MapPin,
  Play,
  Radio,
  User,
  X,
} from 'lucide-react';

```

```tsx
import {
  fetchAllLectures,
  fetchAssessments,
  fetchAssignments,
  fetchBatchPerformance,
  fetchContests,
  fetchLectureSlots,
  fetchSheetTimetable,
  openAssignmentWindow,
  openLectureWindow,
  openQuizWindow,
  type AssessmentItem,
  type AssignmentItem,
  type BatchPerformanceMetrics,
  type ContestItem,
  type LectureAsset,
  type LectureItem,
  type LectureSlotItem,
  type SheetTimetablePayload,
  type SheetTimetableSlot,
} from '../services/bridge';
import { detectSemester, type DegreeBatch } from '../services/semester';

```

2. Add these timetable helpers above `HomeScreen`:

```ts
type TimetableSource = 'newton' | 'sheets';

const DAY_LABELS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
const DAY_FULL_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

function detectCampus(batchTitle: string): string | null {
  const lower = batchTitle.toLowerCase();
  if (lower.includes('svyasa') || lower.includes('s-vyasa') || lower.includes('vyasa')) {
    return 's-vyasa';
  }
  if (lower.includes('adypu') || lower.includes('pune')) {
    return 'adypu';
  }
  if (lower.includes('smru') || lower.includes('st. mary') || lower.includes('st mary')) {
    return 'smru';
  }
  if (lower.includes('rishihood') || lower.includes('sonipat') || /\bru\b/.test(lower)) {
    return 'rishihood';
  }
  return null;
}

function getMondayOfWeek(baseDate: Date, weekOffset: number): Date {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  const day = d.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMon + weekOffset * 7);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getSheetBatchKey(campus: string, sem: string): string {
  return `tohu_sheet_batch_${campus}_${sem}`;
}

function readSheetBatch(campus: string, sem: string): string | null {
  try {
    return localStorage.getItem(getSheetBatchKey(campus, sem));
  } catch {
    return null;
  }
}

function saveSheetBatch(campus: string, sem: string, batch: string): void {
  try {
    localStorage.setItem(getSheetBatchKey(campus, sem), batch);
  } catch {}
}

function isSheetSlotVisible(slot: SheetTimetableSlot, selectedBatch: string | null): boolean {
  if (slot.isClass === false) return false;
  if (!slot.batches || slot.batches.length === 0) return true;
  if (slot.batches.some((b) => b.trim().toUpperCase() === 'ALL')) return true;
  if (!selectedBatch) return false;
  const target = selectedBatch.trim().toUpperCase();
  return slot.batches.some((b) => b.trim().toUpperCase() === target);
}

```

3. Inside `HomeScreen`, add the timetable state and effects right after your existing filter state:

```tsx
  const [timetableSource, setTimetableSource] = useState<TimetableSource>('newton');
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(() => {
    const today = new Date().getDay();
    return today === 0 ? 0 : Math.min(5, today - 1);
  });

  const [lectureSlots, setLectureSlots] = useState<LectureSlotItem[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);

  const [sheetPayload, setSheetPayload] = useState<SheetTimetablePayload | null>(null);
  const [sheetFetched, setSheetFetched] = useState(false);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [selectedSheetBatch, setSelectedSheetBatch] = useState<string | null>(null);
  const [pickingSheetBatch, setPickingSheetBatch] = useState(false);

  const campusId = useMemo(
    () => (activeBatch ? detectCampus(activeBatch.fullLabel || activeBatch.label) : null),
    [activeBatch]
  );
  const semesterNum = useMemo(
    () => (activeBatch ? detectSemester(activeBatch.label || activeBatch.fullLabel) : '1'),
    [activeBatch]
  );

  const weekDays = useMemo(() => {
    const monday = getMondayOfWeek(new Date(), weekOffset);
    return Array.from({ length: 6 }, (_, i) => {
      const date = new Date(monday);
      date.setDate(monday.getDate() + i);
      return date;
    });
  }, [weekOffset]);

  useEffect(() => {
    setSheetPayload(null);
    setSheetFetched(false);
    setSheetError(null);
    setPickingSheetBatch(false);
    if (campusId) {
      setSelectedSheetBatch(readSheetBatch(campusId, semesterNum));
    } else {
      setSelectedSheetBatch(null);
    }
  }, [activeBatch, campusId, semesterNum]);

  useEffect(() => {
    if (!activeBatch || activeBatch.subjects.length === 0) {
      setLectureSlots([]);
      return;
    }

    const startMs = weekDays[0].getTime();
    const endDate = new Date(weekDays[5]);
    endDate.setHours(23, 59, 59, 999);
    const endMs = endDate.getTime();
    const courseHashes = activeBatch.subjects.map((s) => s.hash);

    let cancelled = false;
    setSlotsLoading(true);
    setSlotsError(null);

    fetchLectureSlots(session.access_token, activeBatch.hash, courseHashes, startMs, endMs)
      .then((data) => {
        if (!cancelled) setLectureSlots(data);
      })
      .catch((err) => {
        if (!cancelled) setSlotsError(String(err));
      })
      .finally(() => {
        if (!cancelled) setSlotsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session.access_token, activeBatch, weekDays]);

  useEffect(() => {
    if (timetableSource !== 'sheets' || sheetFetched) return;

    if (!campusId) {
      setSheetPayload(null);
      setSheetFetched(true);
      return;
    }

    let cancelled = false;
    setSheetLoading(true);
    setSheetError(null);

    fetchSheetTimetable(campusId, semesterNum)
      .then((payload) => {
        if (cancelled) return;
        setSheetPayload(payload);
        setSheetFetched(true);
        if (payload && payload.availableBatches.length > 0) {
          const saved = readSheetBatch(campusId, semesterNum);
          if (saved && payload.availableBatches.includes(saved)) {
            setSelectedSheetBatch(saved);
            setPickingSheetBatch(false);
          } else {
            setSelectedSheetBatch(null);
            setPickingSheetBatch(true);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSheetError(String(err));
          setSheetFetched(true);
        }
      })
      .finally(() => {
        if (!cancelled) setSheetLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [timetableSource, sheetFetched, campusId, semesterNum]);

  const newtonDaySlots = useMemo(() => {
    const target = weekDays[selectedDayIdx];
    if (!target) return [];
    const y = target.getFullYear();
    const m = target.getMonth();
    const d = target.getDate();
    return lectureSlots.filter((slot) => {
      const dt = new Date(slot.start_timestamp);
      return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d;
    });
  }, [lectureSlots, weekDays, selectedDayIdx]);

  const sheetDaySlots = useMemo(() => {
    if (!sheetPayload) return [];
    const targetDayName = DAY_FULL_NAMES[selectedDayIdx].toLowerCase();
    const targetDayNum = selectedDayIdx + 1;
    return sheetPayload.schedule
      .filter((slot) => {
        const dayMatches =
          slot.day.trim().toLowerCase() === targetDayName ||
          slot.dayOfWeek === targetDayNum;
        return dayMatches && isSheetSlotVisible(slot, selectedSheetBatch);
      })
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [sheetPayload, selectedDayIdx, selectedSheetBatch]);

  const selectedDateHeading = useMemo(() => {
    const target = weekDays[selectedDayIdx];
    if (!target) return '';
    const weekday = target.toLocaleDateString('en-IN', { weekday: 'long' });
    const rest = target.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    return `${weekday} — ${rest}`;
  }, [weekDays, selectedDayIdx]);

```

4. Inside the `view === 'overview'` section of `HomeScreen.tsx`, append this `<section className="home-timetable">` right after `</section>` (the `home-overview` section):

```tsx
              <section className="home-timetable" aria-label="Timetable">
                <div className="tt-header">
                  <div className="home-section-head">
                    <span className="home-kicker">TIMETABLE &amp; LIVE CLASSES</span>
                    <h2 className="home-section-title">{selectedDateHeading}</h2>
                  </div>

                  <div className="tt-controls">
                    <div className="tt-source-toggle" role="tablist" aria-label="Timetable source">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={timetableSource === 'newton'}
                        className={`tt-source-btn${timetableSource === 'newton' ? ' is-active' : ''}`}
                        onClick={() => setTimetableSource('newton')}
                      >
                        Newton Portal
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={timetableSource === 'sheets'}
                        className={`tt-source-btn${timetableSource === 'sheets' ? ' is-active' : ''}`}
                        onClick={() => setTimetableSource('sheets')}
                      >
                        Google Sheet
                      </button>
                    </div>

                    {timetableSource === 'sheets' &&
                      sheetPayload &&
                      sheetPayload.availableBatches.length > 0 &&
                      selectedSheetBatch && (
                        <button
                          type="button"
                          className="tt-batch-btn pressable"
                          onClick={() => setPickingSheetBatch((prev) => !prev)}
                        >
                          {selectedSheetBatch}
                        </button>
                      )}
                  </div>
                </div>

                <div className="tt-day-strip">
                  {timetableSource === 'newton' && (
                    <button
                      type="button"
                      className="tt-nav-arrow pressable"
                      aria-label="Previous week"
                      onClick={() => setWeekOffset((w) => w - 1)}
                    >
                      <ChevronLeft size={15} />
                    </button>
                  )}

                  <div className="tt-days">
                    {weekDays.map((date, idx) => {
                      const isSelected = idx === selectedDayIdx;
                      const isToday =
                        date.toDateString() === new Date().toDateString();
                      return (
                        <button
                          key={DAY_LABELS[idx]}
                          type="button"
                          className={`tt-day-btn${isSelected ? ' is-active' : ''}${isToday ? ' is-today' : ''}`}
                          onClick={() => setSelectedDayIdx(idx)}
                        >
                          <span className="tt-day-name">{DAY_LABELS[idx]}</span>
                          {timetableSource === 'newton' && (
                            <span className="tt-day-num">{date.getDate()}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {timetableSource === 'newton' && (
                    <button
                      type="button"
                      className="tt-nav-arrow pressable"
                      aria-label="Next week"
                      onClick={() => setWeekOffset((w) => w + 1)}
                    >
                      <ChevronRight size={15} />
                    </button>
                  )}
                </div>

                {timetableSource === 'newton' ? (
                  <div className="tt-list">
                    {slotsError && <div className="home-error">{slotsError}</div>}
                    {slotsLoading && lectureSlots.length === 0 ? (
                      <div className="tt-empty">Loading schedule...</div>
                    ) : newtonDaySlots.length === 0 ? (
                      <div className="tt-empty">No classes scheduled for this day.</div>
                    ) : (
                      newtonDaySlots.map((slot) => {
                        const now = Date.now();
                        const isLive =
                          now >= slot.start_timestamp && now <= slot.end_timestamp;
                        const isUpcoming = now < slot.start_timestamp;
                        const statusLabel = isLive
                          ? 'LIVE'
                          : isUpcoming
                            ? 'UPCOMING'
                            : 'COMPLETED';

                        return (
                          <article key={slot.hash} className="home-card tt-card">
                            <div className="tt-card-top">
                              <div className="tt-card-title-row">
                                <span className="tt-card-subject">{slot.course_name}</span>
                                <span
                                  className={`tt-state-pill${isLive ? ' is-live' : ''}`}
                                >
                                  {statusLabel}
                                </span>
                              </div>
                              <span className="tt-time-pill">
                                <Clock size={12} />
                                <span>
                                  {formatClock(slot.start_timestamp)} –{' '}
                                  {formatClock(slot.end_timestamp)}
                                </span>
                              </span>
                            </div>

                            {slot.lecture_title && (
                              <p className="tt-card-topic">{slot.lecture_title}</p>
                            )}

                            {slot.instructor && (
                              <span className="tt-card-instructor">
                                <User size={13} />
                                <span>{slot.instructor}</span>
                              </span>
                            )}

                            <div className="tt-card-footer">
                              <div className="tt-card-meta">
                                {slot.room && (
                                  <span className="tt-room-pill">
                                    <MapPin size={12} />
                                    <span>{slot.room}</span>
                                  </span>
                                )}
                                {slot.additional_courses.map((extra) => (
                                  <span key={extra} className="tt-batch-tag">
                                    {extra}
                                  </span>
                                ))}
                              </div>

                              <div className="tt-card-actions">
                                {slot.can_join_lecture && slot.lecture_hash && (
                                  <button
                                    type="button"
                                    className="tt-join-btn pressable"
                                    onClick={() =>
                                      openLectureWindow(
                                        slot.course_hash,
                                        slot.lecture_hash!,
                                        slot.course_name
                                      ).catch(() => {})
                                    }
                                  >
                                    <Radio size={13} />
                                    <span>Join Live</span>
                                  </button>
                                )}

                                {!slot.can_join_lecture && slot.lecture_hash && (
                                  <button
                                    type="button"
                                    className="tt-open-btn pressable"
                                    onClick={() =>
                                      openLectureWindow(
                                        slot.course_hash,
                                        slot.lecture_hash!,
                                        slot.lecture_title || slot.course_name
                                      ).catch(() => {})
                                    }
                                  >
                                    <ExternalLink size={13} />
                                    <span>Open Lecture</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                ) : (
                  <div className="tt-list">
                    {sheetError && <div className="home-error">{sheetError}</div>}
                    {sheetLoading ? (
                      <div className="tt-empty">Loading Google Sheet timetable...</div>
                    ) : !sheetPayload ? (
                      <div className="tt-empty">Coming soon to your campus.</div>
                    ) : pickingSheetBatch ||
                      (sheetPayload.availableBatches.length > 0 && !selectedSheetBatch) ? (
                      <div className="home-card tt-batch-prompt">
                        <span className="home-card-tag">SELECT YOUR BATCH</span>
                        <p className="home-strip-desc">
                          Choose your section to display your Google Sheet timetable.
                        </p>
                        <div className="tt-batch-grid">
                          {sheetPayload.availableBatches.map((batchName) => {
                            const isSelected = batchName === selectedSheetBatch;
                            return (
                              <button
                                key={batchName}
                                type="button"
                                className={`tt-batch-option pressable${isSelected ? ' is-active' : ''}`}
                                onClick={() => {
                                  if (campusId) {
                                    saveSheetBatch(campusId, semesterNum, batchName);
                                  }
                                  setSelectedSheetBatch(batchName);
                                  setPickingSheetBatch(false);
                                }}
                              >
                                {batchName}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : sheetDaySlots.length === 0 ? (
                      <div className="tt-empty">No classes scheduled for this day.</div>
                    ) : (
                      sheetDaySlots.map((slot) => (
                        <article key={slot.id} className="home-card tt-card">
                          <div className="tt-card-top">
                            <span className="tt-card-subject">{slot.subject}</span>
                            <span className="tt-time-pill">
                              <Clock size={12} />
                              <span>
                                {slot.startTime} – {slot.endTime}
                              </span>
                            </span>
                          </div>

                          <div className="tt-card-footer">
                            <div className="tt-card-meta">
                              {slot.room && (
                                <span className="tt-room-pill">
                                  <MapPin size={12} />
                                  <span>{slot.room}</span>
                                </span>
                              )}
                            </div>

                            {slot.batches.length > 0 && (
                              <div className="tt-card-meta">
                                {slot.batches.map((b) => (
                                  <span key={b} className="tt-batch-tag">
                                    {b}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                )}
              </section>

```

---

### 3. `frontend/src/styling/home.css` (append timetable styles)

```css
.home-timetable {
  display: flex;
  flex-direction: column;
  gap: 1.15rem;
  padding-top: 0.75rem;
}

.tt-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.tt-controls {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  flex-wrap: wrap;
}

.tt-source-toggle {
  display: inline-flex;
  align-items: center;
  padding: 3px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-subtle);
  border: 1px solid var(--hairline);
  gap: 2px;
}

.tt-source-btn {
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 0.8rem;
  font-weight: 500;
  padding: 6px 13px;
  border-radius: var(--radius-pill);
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
}

.tt-source-btn:hover {
  color: var(--ink);
}

.tt-source-btn.is-active {
  color: var(--ink);
  background-color: var(--bg-elevated);
  border-color: var(--hairline-strong);
}

.tt-batch-btn {
  height: 34px;
  padding: 0 13px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--hairline-strong);
  background-color: var(--bg-elevated);
  color: var(--ink);
  font-size: 0.78rem;
  font-weight: 500;
}

.tt-batch-btn:hover {
  background-color: var(--bg-hover);
  border-color: var(--accent-line);
}

.tt-day-strip {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.45rem;
  border-radius: var(--radius-panel);
  border: 1px solid var(--hairline);
  background-color: var(--bg-elevated);
}

.tt-nav-arrow {
  width: 34px;
  height: 34px;
  border-radius: var(--radius-pill);
  border: none;
  background: transparent;
  color: var(--ink-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.tt-nav-arrow:hover {
  background-color: var(--bg-hover);
  color: var(--ink);
}

.tt-days {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 0.35rem;
}

.tt-day-btn {
  border: none;
  background: transparent;
  color: var(--ink-secondary);
  padding: 0.55rem 0.4rem;
  border-radius: var(--radius-control);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  transition: background-color 140ms ease, color 140ms ease;
}

.tt-day-btn:hover {
  background-color: var(--bg-hover);
  color: var(--ink);
}

.tt-day-btn.is-active {
  background-color: var(--ink);
  color: var(--ink-inverse);
}

.tt-day-name {
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.tt-day-num {
  font-size: 0.95rem;
  font-weight: 600;
}

.tt-day-btn.is-today:not(.is-active) .tt-day-num {
  color: var(--accent);
}

.tt-list {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.tt-empty {
  padding: 2.25rem 1.5rem;
  border-radius: var(--radius-panel);
  border: 1px solid var(--hairline);
  background-color: var(--bg-elevated);
  text-align: center;
  font-size: 0.9rem;
  color: var(--ink-tertiary);
}

.tt-card {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  padding: 1.25rem 1.5rem;
}

.tt-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.tt-card-title-row {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
}

.tt-card-subject {
  font-size: 1rem;
  font-weight: 600;
  color: var(--ink);
}

.tt-state-pill {
  font-size: 0.66rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  padding: 3px 9px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--hairline);
  color: var(--ink-tertiary);
  background-color: var(--bg);
}

.tt-state-pill.is-live {
  color: var(--accent);
  border-color: var(--accent-line);
  background-color: var(--accent-soft);
}

.tt-time-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.78rem;
  font-weight: 500;
  color: var(--ink-secondary);
  padding: 5px 11px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--hairline);
  background-color: var(--bg);
}

.tt-card-topic {
  margin: 0;
  font-size: 0.875rem;
  color: var(--ink-secondary);
}

.tt-card-instructor {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.825rem;
  color: var(--ink-tertiary);
}

.tt-card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  padding-top: 0.65rem;
  border-top: 1px solid var(--hairline);
}

.tt-card-meta {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
  min-width: 0;
}

.tt-room-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.76rem;
  color: var(--ink-secondary);
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--hairline);
  background-color: var(--bg);
  max-width: 100%;
  word-break: break-word;
}

.tt-batch-tag {
  font-size: 0.72rem;
  font-weight: 500;
  color: var(--ink-tertiary);
  padding: 4px 9px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--hairline);
  background-color: var(--bg);
}

.tt-card-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.tt-join-btn {
  height: 34px;
  padding: 0 14px;
  border: none;
  border-radius: var(--radius-pill);
  background-color: var(--ink);
  color: var(--ink-inverse);
  font-size: 0.8rem;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.tt-open-btn {
  height: 34px;
  padding: 0 13px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--hairline-strong);
  background-color: var(--bg);
  color: var(--ink);
  font-size: 0.78rem;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.tt-open-btn:hover {
  background-color: var(--bg-hover);
  border-color: var(--accent-line);
}

.tt-batch-prompt {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.tt-batch-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.tt-batch-option {
  padding: 8px 14px;
  border-radius: var(--radius-control);
  border: 1px solid var(--hairline-strong);
  background-color: var(--bg);
  color: var(--ink);
  font-size: 0.85rem;
  font-weight: 500;
}

.tt-batch-option:hover {
  background-color: var(--bg-hover);
  border-color: var(--accent-line);
}

.tt-batch-option.is-active {
  background-color: var(--accent-soft);
  border-color: var(--accent-line);
  color: var(--accent);
}

```
