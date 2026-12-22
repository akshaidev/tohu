Here are the updates to add recording/asset color classification, the split-screen lecture inspector with asset downloads, and the native Newton lecture page window.

---

### 1. `backend/src/models.rs`

Add `total_recording_duration` and `#[serde(default)]` on `lecture_assets` in `LectureItem`:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LectureItem {
    pub hash: String,
    pub course: CourseRef,
    pub title: String,
    pub start_timestamp: String,
    pub end_timestamp: String,
    pub attended: bool,
    pub attendance_waived: bool,
    #[serde(default)]
    pub total_recording_duration: Option<serde_json::Value>,
    #[serde(default)]
    pub lecture_assets: Vec<LectureAsset>,
}

```

---

### 2. `backend/src/commands.rs`

Add `open_lecture_window`:

```rust
#[tauri::command]
pub fn open_lecture_window(
    app: AppHandle,
    course_hash: String,
    lecture_hash: String,
    title: String,
) -> Result<(), String> {
    let label = format!("tohu-lecture-{}", lecture_hash);
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(());
    }

    let url = Url::parse(&format!(
        "https://my.newtonschool.co/course/{}/lecture/{}",
        course_hash, lecture_hash
    ))
    .map_err(|e| e.to_string())?;

    WebviewWindowBuilder::new(&app, label, WebviewUrl::External(url))
        .title(&title)
        .inner_size(1180.0, 780.0)
        .center()
        .resizable(true)
        .build()
        .map_err(|e| format!("Failed to open lecture window: {}", e))?;

    Ok(())
}

```

---

### 3. `backend/src/lib.rs`

Register `commands::open_lecture_window,` inside `tauri::generate_handler![...]`.

---

### 4. `frontend/src/services/bridge.ts`

Add `total_recording_duration` to `LectureItem` and export `openLectureWindow`:

```ts
export interface LectureItem {
  hash: string;
  course: CourseRef;
  title: string;
  start_timestamp: string;
  end_timestamp: string;
  attended: boolean;
  attendance_waived: boolean;
  total_recording_duration?: number | string | null;
  lecture_assets: LectureAsset[];
}

```

```ts
export function openLectureWindow(
  courseHash: string,
  lectureHash: string,
  title: string
): Promise<void> {
  return invoke<void>('open_lecture_window', {
    courseHash,
    lectureHash,
    title,
  });
}

```

---

### 5. `frontend/src/screens/HomeScreen.tsx`

1. Update imports from `lucide-react` and `../services/bridge`:

```tsx
import { ArrowLeft, ChevronRight, Download, ExternalLink, FileText, Play, X } from 'lucide-react';

```

```tsx
import {
  fetchAllLectures,
  fetchAssessments,
  fetchAssignments,
  fetchBatchPerformance,
  fetchContests,
  openAssignmentWindow,
  openLectureWindow,
  openQuizWindow,
  type AssessmentItem,
  type AssignmentItem,
  type BatchPerformanceMetrics,
  type ContestItem,
  type LectureAsset,
  type LectureItem,
} from '../services/bridge';

```

2. Add these lecture asset/recording helpers above `HomeScreen`:

```ts
function hasVideoRecording(lecture: LectureItem): boolean {
  return (
    lecture.total_recording_duration !== null &&
    lecture.total_recording_duration !== undefined &&
    lecture.total_recording_duration !== ''
  );
}

function getValidAssets(lecture: LectureItem): LectureAsset[] {
  const raw = Array.isArray(lecture.lecture_assets) ? lecture.lecture_assets : [];
  return raw
    .filter((a) => Boolean(a.user_upload?.url || a.link_url))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

function getAssetName(asset: LectureAsset): string {
  return asset.label?.trim() || asset.user_upload?.name || asset.link_url || 'Resource';
}

function getAssetUrl(asset: LectureAsset): string {
  return asset.user_upload?.url || asset.link_url || '';
}

function formatFileSize(bytes?: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

```

3. Inside `HomeScreen`, add `selectedLecture` state and clear it on batch or view change:

```ts
const [selectedLecture, setSelectedLecture] = useState<LectureItem | null>(null);

```

Inside the `activeBatch` `useEffect`, add `setSelectedLecture(null);`. When clicking **Back to Home** in the lectures view, call `setSelectedLecture(null); setView('overview');`.

4. Replace the lectures table section inside `view === 'lectures'` with the split-pane layout:

```tsx
              <div className="lecture-legend">
                <span className="lecture-legend-item is-video">Recording</span>
                <span className="lecture-legend-item is-assets">Assets</span>
                <span className="lecture-legend-item is-both">Recording &amp; Assets</span>
              </div>

              {detailError && <div className="home-error">{detailError}</div>}

              <div className={`lectures-split${selectedLecture ? ' is-split' : ''}`}>
                <div className="detail-table">
                  <div className="detail-table-head detail-cols-lectures">
                    <span>LECTURE</span>
                    <span>DATE</span>
                    <span>STATUS</span>
                  </div>
                  {detailLoading && !lectures ? (
                    <div className="detail-empty">Loading lectures...</div>
                  ) : filteredLectures.length === 0 ? (
                    <div className="detail-empty">No lectures found.</div>
                  ) : (
                    filteredLectures.map((lec) => {
                      const isPresent = lec.attended || lec.attendance_waived;
                      const hasVideo = hasVideoRecording(lec);
                      const assets = getValidAssets(lec);
                      const hasAssets = assets.length > 0;
                      const kindClass =
                        hasVideo && hasAssets
                          ? ' is-both'
                          : hasVideo
                            ? ' is-video'
                            : hasAssets
                              ? ' is-assets'
                              : '';
                      const isSelected = selectedLecture?.hash === lec.hash;

                      return (
                        <button
                          key={lec.hash}
                          type="button"
                          className={`detail-table-row detail-row-btn detail-cols-lectures lecture-row${kindClass}${isSelected ? ' is-selected' : ''}`}
                          onClick={() => setSelectedLecture(lec)}
                        >
                          <div className="detail-cell-main">
                            <span className="detail-row-title">{lec.title}</span>
                            <span className="detail-row-sub">
                              {lec.course.short_display_name || lec.course.title}
                              {hasAssets ? ` · ${assets.length} file${assets.length > 1 ? 's' : ''}` : ''}
                            </span>
                          </div>
                          <span className="detail-cell-muted">
                            {formatShortDate(lec.start_timestamp)}
                          </span>
                          <span className={`detail-status${isPresent ? ' is-good' : ' is-missed'}`}>
                            {lec.attendance_waived ? 'WAIVED' : isPresent ? 'ATTENDED' : 'ABSENT'}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                <AnimatePresence>
                  {selectedLecture && (
                    <motion.aside
                      key={selectedLecture.hash}
                      className="lecture-inspector"
                      initial={{ opacity: 0, x: 14 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 14 }}
                      transition={TACTILE_SPRING}
                    >
                      <div className="lecture-inspector-top">
                        <span className="home-card-tag">
                          {selectedLecture.course.short_display_name || selectedLecture.course.title}
                        </span>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label="Close lecture details"
                          onClick={() => setSelectedLecture(null)}
                        >
                          <X size={14} />
                        </button>
                      </div>

                      <h2 className="lecture-inspector-title">{selectedLecture.title}</h2>
                      <p className="lecture-inspector-date">
                        {formatShortDate(selectedLecture.start_timestamp)}
                      </p>

                      <button
                        type="button"
                        className="lecture-page-btn pressable"
                        onClick={() =>
                          openLectureWindow(
                            selectedLecture.course.hash,
                            selectedLecture.hash,
                            selectedLecture.title
                          ).catch(() => {})
                        }
                      >
                        {hasVideoRecording(selectedLecture) ? (
                          <Play size={14} />
                        ) : (
                          <ExternalLink size={14} />
                        )}
                        <span>Open Lecture Page</span>
                      </button>

                      <div className="lecture-inspector-divider" />

                      <span className="home-card-tag">ASSETS</span>

                      {(() => {
                        const assets = getValidAssets(selectedLecture);
                        if (assets.length === 0) {
                          return (
                            <p className="lecture-assets-empty">
                              No assets available for download.
                            </p>
                          );
                        }
                        return (
                          <div className="lecture-asset-list">
                            {assets.map((asset) => {
                              const name = getAssetName(asset);
                              const url = getAssetUrl(asset);
                              const size = formatFileSize(asset.file_size_in_bytes);
                              return (
                                <a
                                  key={asset.hash}
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  download={asset.user_upload?.name || undefined}
                                  className="lecture-asset-row pressable"
                                >
                                  <div className="lecture-asset-info">
                                    <FileText size={15} className="lecture-asset-icon" />
                                    <div className="lecture-asset-copy">
                                      <span className="lecture-asset-name">{name}</span>
                                      {size && <span className="lecture-asset-size">{size}</span>}
                                    </div>
                                  </div>
                                  <Download size={15} className="lecture-asset-dl" />
                                </a>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </motion.aside>
                  )}
                </AnimatePresence>
              </div>

```

---

### 6. `frontend/src/styling/home.css` (append lecture classification & split-pane styles)

```css
.lecture-legend {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
}

.lecture-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.78rem;
  color: var(--ink-tertiary);
}

.lecture-legend-item::before {
  content: '';
  width: 8px;
  height: 8px;
  border-radius: var(--radius-pill);
}

.lecture-legend-item.is-video::before {
  background-color: #8b5cf6;
}

.lecture-legend-item.is-assets::before {
  background-color: var(--accent);
}

.lecture-legend-item.is-both::before {
  background-color: #eab308;
}

.lectures-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.25rem;
  align-items: start;
}

.lectures-split.is-split {
  grid-template-columns: minmax(0, 1.35fr) minmax(300px, 0.85fr);
}

.lecture-row {
  border-left: 3px solid transparent;
}

.lecture-row.is-video {
  border-left-color: #8b5cf6;
  background-color: rgba(139, 92, 246, 0.08);
}

.lecture-row.is-assets {
  border-left-color: var(--accent);
  background-color: var(--accent-soft);
}

.lecture-row.is-both {
  border-left-color: #eab308;
  background-color: rgba(234, 179, 8, 0.1);
}

.lecture-row.is-selected {
  outline: 1px solid var(--hairline-strong);
  outline-offset: -1px;
}

.lecture-inspector {
  position: sticky;
  top: 1rem;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-panel);
  background-color: var(--bg-elevated);
  padding: 1.35rem 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.lecture-inspector-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.lecture-inspector-title {
  font-family: var(--font-display);
  font-size: 1.25rem;
  font-weight: 500;
  line-height: 1.25;
  margin: 0;
  color: var(--ink);
  word-break: break-word;
}

.lecture-inspector-date {
  margin: -0.35rem 0 0;
  font-size: 0.85rem;
  color: var(--ink-tertiary);
}

.lecture-page-btn {
  width: 100%;
  height: 42px;
  border: 1px solid var(--hairline-strong);
  border-radius: var(--radius-control);
  background-color: var(--bg);
  color: var(--ink);
  font-size: 0.875rem;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.lecture-page-btn:hover {
  background-color: var(--bg-hover);
  border-color: var(--accent-line);
}

.lecture-inspector-divider {
  height: 1px;
  background-color: var(--hairline);
  margin: 0.25rem 0;
}

.lecture-assets-empty {
  margin: 0.25rem 0 0;
  font-size: 0.875rem;
  color: var(--ink-tertiary);
}

.lecture-asset-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.lecture-asset-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.75rem 0.9rem;
  border-radius: var(--radius-control);
  border: 1px solid var(--hairline);
  background-color: var(--bg);
  color: var(--ink);
  text-decoration: none;
}

.lecture-asset-row:hover {
  background-color: var(--bg-hover);
  border-color: var(--accent-line);
}

.lecture-asset-info {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.lecture-asset-icon {
  color: var(--accent);
  flex-shrink: 0;
}

.lecture-asset-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.lecture-asset-name {
  font-size: 0.85rem;
  font-weight: 500;
  color: var(--ink);
  word-break: break-word;
}

.lecture-asset-size {
  font-size: 0.75rem;
  color: var(--ink-tertiary);
}

.lecture-asset-dl {
  color: var(--ink-secondary);
  flex-shrink: 0;
}

@media (max-width: 900px) {
  .lectures-split.is-split {
    grid-template-columns: 1fr;
  }
}

```
