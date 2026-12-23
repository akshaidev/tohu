No more files needed—everything required (`calendar.ts`, `omen.css`, `OmenScreen.tsx`, and the `voidd-dispatcher` / `manifest.json` endpoints) is already in place.

Here is the full-screen **Predict Attendance** experience:

* **Google Sheet campuses**: Auto-detects the sheet, lets you pick your batch (sharing the Home screen's saved batch), pre-fills every slot against `manifest.aliases` for a quick one-time verification, and builds your Mon–Sat schedule from it.


* **Non-sheet campuses**: Opens straight into a clean Mon–Sat schedule builder listing individual ungrouped subjects with `-` / `+` steppers.
* **Predictor**: Click a **From** date and a **To** date (click the same date twice for a single day) to mark ranges as **Skip** or **Attend** while automatically skipping weekends, holidays, and custom no-class events from `calendar.ts`. **Long-press** (or right-click) any active day to toggle individual classes on that day, and use the bottom bar anytime to edit your weekly schedule or re-verify sheet mappings.



---

### 1. `frontend/src/services/predictSchedule.ts`

```ts
import type { SheetTimetablePayload, SheetTimetableSlot } from './bridge';
import type { SubjectStub } from './semester';

export type WeekdayKey =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday';

export const WEEKDAY_KEYS: WeekdayKey[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

export const WEEKDAY_LABELS: Record<WeekdayKey, { short: string; full: string }> = {
  monday: { short: 'Mon', full: 'Monday' },
  tuesday: { short: 'Tue', full: 'Tuesday' },
  wednesday: { short: 'Wed', full: 'Wednesday' },
  thursday: { short: 'Thu', full: 'Thursday' },
  friday: { short: 'Fri', full: 'Friday' },
  saturday: { short: 'Sat', full: 'Saturday' },
};

export type DayClassCounts = Record<string, number>;
export type WeeklyClassSchedule = Record<WeekdayKey, DayClassCounts>;
export type SlotMappingRecord = Record<string, string | null>;

const SCHEDULE_PREFIX = 'tohu_predict_schedule_';
const ALIASES_PREFIX = 'tohu_predict_aliases_';
const VERIFIED_PREFIX = 'tohu_predict_verified_';

const DEFAULT_IGNORED_SLOTS = [
  'LUNCH',
  'RECESS',
  'CONTEST',
  'LHL',
  'BREAK',
  'ASSEMBLY',
  'SPORTS',
  'BREAKS',
];

export function createEmptySchedule(): WeeklyClassSchedule {
  return {
    monday: {},
    tuesday: {},
    wednesday: {},
    thursday: {},
    friday: {},
    saturday: {},
  };
}

export function detectSheetCampus(batchTitle: string): string | null {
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

export function readSheetBatch(campus: string, sem: string): string | null {
  try {
    return localStorage.getItem(`tohu_sheet_batch_${campus}_${sem}`);
  } catch {
    return null;
  }
}

export function saveSheetBatch(campus: string, sem: string, batch: string): void {
  try {
    localStorage.setItem(`tohu_sheet_batch_${campus}_${sem}`, batch);
  } catch {}
}

export function readWeeklySchedule(batchHash: string): WeeklyClassSchedule {
  try {
    const raw = localStorage.getItem(`${SCHEDULE_PREFIX}${batchHash}`);
    if (!raw) return createEmptySchedule();
    const parsed = JSON.parse(raw) as Record<string, Record<string, unknown>>;
    const normalized = createEmptySchedule();
    for (const day of WEEKDAY_KEYS) {
      const dayObj = parsed?.[day];
      if (dayObj && typeof dayObj === 'object') {
        for (const [hash, count] of Object.entries(dayObj)) {
          if (typeof count === 'number' && !Number.isNaN(count) && count > 0) {
            normalized[day][hash] = Math.min(6, Math.floor(count));
          }
        }
      }
    }
    return normalized;
  } catch {
    return createEmptySchedule();
  }
}

export function saveWeeklySchedule(batchHash: string, schedule: WeeklyClassSchedule): void {
  try {
    localStorage.setItem(`${SCHEDULE_PREFIX}${batchHash}`, JSON.stringify(schedule));
  } catch {}
}

export function readUserSlotMappings(batchHash: string): SlotMappingRecord {
  try {
    const raw = localStorage.getItem(`${ALIASES_PREFIX}${batchHash}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SlotMappingRecord) : {};
  } catch {
    return {};
  }
}

export function saveUserSlotMappings(batchHash: string, mappings: SlotMappingRecord): void {
  try {
    localStorage.setItem(`${ALIASES_PREFIX}${batchHash}`, JSON.stringify(mappings));
  } catch {}
}

export function isScheduleVerified(batchHash: string): boolean {
  try {
    return localStorage.getItem(`${VERIFIED_PREFIX}${batchHash}`) === '1';
  } catch {
    return false;
  }
}

export function markScheduleVerified(batchHash: string): void {
  try {
    localStorage.setItem(`${VERIFIED_PREFIX}${batchHash}`, '1');
  } catch {}
}

export function getDayTotalClasses(schedule: WeeklyClassSchedule, day: WeekdayKey): number {
  return Object.values(schedule[day] || {}).reduce(
    (sum, n) => sum + (typeof n === 'number' && n > 0 ? n : 0),
    0
  );
}

export function getTotalWeeklyClasses(schedule: WeeklyClassSchedule): number {
  return WEEKDAY_KEYS.reduce((sum, day) => sum + getDayTotalClasses(schedule, day), 0);
}

export function getWeekdayKeyFromSlot(slot: {
  dayOfWeek?: number | null;
  day?: string;
}): WeekdayKey | null {
  if (typeof slot.dayOfWeek === 'number' && slot.dayOfWeek >= 1 && slot.dayOfWeek <= 6) {
    return WEEKDAY_KEYS[slot.dayOfWeek - 1] ?? null;
  }
  if (slot.day) {
    const lower = slot.day.trim().toLowerCase();
    if (lower.startsWith('mon')) return 'monday';
    if (lower.startsWith('tue')) return 'tuesday';
    if (lower.startsWith('wed')) return 'wednesday';
    if (lower.startsWith('thu')) return 'thursday';
    if (lower.startsWith('fri')) return 'friday';
    if (lower.startsWith('sat')) return 'saturday';
  }
  return null;
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function extractManifestAliases(manifest: Record<string, unknown> | null): {
  aliases: Record<string, string>;
  ignoredSlots: string[];
} {
  const rawAliases = manifest?.aliases;
  const aliases: Record<string, string> = {};
  if (rawAliases && typeof rawAliases === 'object') {
    for (const [key, val] of Object.entries(rawAliases as Record<string, unknown>)) {
      if (typeof val === 'string') {
        aliases[normalizeText(key)] = val;
      }
    }
  }

  const rawIgnored = manifest?.ignoredSlots;
  const ignoredSlots = Array.isArray(rawIgnored)
    ? rawIgnored.filter((s): s is string => typeof s === 'string')
    : DEFAULT_IGNORED_SLOTS;

  return { aliases, ignoredSlots };
}

export function isIgnoredSlotName(slotName: string, ignoredSlots: string[]): boolean {
  const upper = slotName.trim().toUpperCase();
  if (!upper) return true;
  return ignoredSlots.some((entry) => {
    const token = entry.trim().toUpperCase();
    return token.length > 0 && (upper === token || upper.includes(token));
  });
}

function isSlotInBatch(slot: SheetTimetableSlot, batchName: string | null): boolean {
  if (slot.isClass === false || !slot.subject?.trim()) return false;
  if (!slot.batches || slot.batches.length === 0) return true;
  if (slot.batches.some((b) => b.trim().toUpperCase() === 'ALL')) return true;
  if (!batchName) return false;
  const target = batchName.trim().toUpperCase();
  return slot.batches.some((b) => b.trim().toUpperCase() === target);
}

export function resolveDefaultSubjectHash(
  slotName: string,
  userMappings: SlotMappingRecord,
  manifestAliases: Record<string, string>,
  subjects: SubjectStub[]
): string | null | undefined {
  const normalized = normalizeText(slotName);
  const subjectHashSet = new Set(subjects.map((s) => s.hash));

  if (Object.prototype.hasOwnProperty.call(userMappings, slotName)) {
    const saved = userMappings[slotName];
    if (saved === null) return null;
    if (saved && subjectHashSet.has(saved)) return saved;
  }

  const aliasTarget = manifestAliases[normalized];
  if (aliasTarget) {
    const candidates = aliasTarget
      .split(',')
      .map((s) => normalizeText(s))
      .filter(Boolean);

    for (const candidate of candidates) {
      const exact = subjects.find(
        (s) => normalizeText(s.name) === candidate || normalizeText(s.fullName) === candidate
      );
      if (exact) return exact.hash;
    }

    for (const candidate of candidates) {
      const partial = subjects.find(
        (s) =>
          normalizeText(s.name).includes(candidate) ||
          candidate.includes(normalizeText(s.name))
      );
      if (partial) return partial.hash;
    }
  }

  const direct = subjects.find(
    (s) => normalizeText(s.name) === normalized || normalizeText(s.fullName) === normalized
  );
  if (direct) return direct.hash;

  return undefined;
}

export function getUniqueSheetSlots(
  payload: SheetTimetablePayload,
  batchName: string | null,
  ignoredSlots: string[]
): string[] {
  const set = new Set<string>();
  for (const slot of payload.schedule) {
    if (!isSlotInBatch(slot, batchName)) continue;
    const name = slot.subject.trim();
    if (isIgnoredSlotName(name, ignoredSlots)) continue;
    if (!getWeekdayKeyFromSlot(slot)) continue;
    set.add(name);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function buildScheduleFromSheet(
  payload: SheetTimetablePayload,
  batchName: string | null,
  mappings: SlotMappingRecord,
  ignoredSlots: string[]
): WeeklyClassSchedule {
  const schedule = createEmptySchedule();
  for (const slot of payload.schedule) {
    if (!isSlotInBatch(slot, batchName)) continue;
    const name = slot.subject.trim();
    if (isIgnoredSlotName(name, ignoredSlots)) continue;
    const dayKey = getWeekdayKeyFromSlot(slot);
    if (!dayKey) continue;
    const hash = mappings[name];
    if (typeof hash === 'string' && hash.length > 0) {
      schedule[dayKey][hash] = (schedule[dayKey][hash] ?? 0) + 1;
    }
  }
  return schedule;
}

```

---

### 2. `frontend/src/screens/PredictScreen.tsx`

```tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import {
  computeMetrics,
  type OverallMetrics,
  type Threshold,
} from '../services/attendanceMath';
import {
  fetchManifest,
  fetchSheetTimetable,
  type SheetTimetablePayload,
  type SubjectAttendanceStat,
} from '../services/bridge';
import {
  buildHolidayMap,
  detectManifestCampus,
  formatDateKey,
  isDateInEvent,
  readCachedManifest,
  readCustomEvents,
  saveCachedManifest,
  type CustomCalendarEvent,
  type ManifestCalendarEntry,
} from '../services/calendar';
import type { DisplaySubjectItem } from '../services/combinations';
import {
  buildScheduleFromSheet,
  detectSheetCampus,
  extractManifestAliases,
  getDayTotalClasses,
  getTotalWeeklyClasses,
  getUniqueSheetSlots,
  isScheduleVerified,
  markScheduleVerified,
  readSheetBatch,
  readUserSlotMappings,
  readWeeklySchedule,
  resolveDefaultSubjectHash,
  saveSheetBatch,
  saveUserSlotMappings,
  saveWeeklySchedule,
  WEEKDAY_KEYS,
  WEEKDAY_LABELS,
  type SlotMappingRecord,
  type WeekdayKey,
  type WeeklyClassSchedule,
} from '../services/predictSchedule';
import { detectSemester, type DegreeBatch } from '../services/semester';

type PredictStep = 'loading' | 'verify-sheet' | 'edit-schedule' | 'predict';
type DayAction = 'leave' | 'attend';

interface PredictScreenProps {
  activeBatch: DegreeBatch;
  threshold: Threshold;
  overall: OverallMetrics;
  displaySubjects: DisplaySubjectItem[];
  statsMap: Map<string, SubjectAttendanceStat>;
  onClose: () => void;
}

interface ScheduledPeriod {
  classId: string;
  subjectHash: string;
  subjectName: string;
}

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;

const DAY_INDEX_TO_KEY: Record<number, WeekdayKey> = {
  1: 'monday',
  2: 'tuesday',
  3: 'wednesday',
  4: 'thursday',
  5: 'friday',
  6: 'saturday',
};

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function isWeekendDate(key: string): boolean {
  const day = parseDateKey(key).getDay();
  return day === 0 || day === 6;
}

function formatReadableDate(key: string): string {
  const date = parseDateKey(key);
  return date.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  });
}

export function PredictScreen({
  activeBatch,
  threshold,
  overall,
  displaySubjects,
  statsMap,
  onClose,
}: PredictScreenProps) {
  const subjects = activeBatch.subjects;
  const sheetCampus = useMemo(
    () => detectSheetCampus(activeBatch.fullLabel || activeBatch.label),
    [activeBatch]
  );
  const manifestCampus = useMemo(
    () => detectManifestCampus(activeBatch.fullLabel || activeBatch.label),
    [activeBatch]
  );
  const sem = useMemo(
    () => detectSemester(activeBatch.label || activeBatch.fullLabel),
    [activeBatch]
  );

  const [step, setStep] = useState<PredictStep>('loading');
  const [manifest, setManifest] = useState<Record<string, unknown> | null>(readCachedManifest);
  const [sheetPayload, setSheetPayload] = useState<SheetTimetablePayload | null>(null);
  const [sheetBatch, setSheetBatch] = useState<string | null>(() =>
    sheetCampus ? readSheetBatch(sheetCampus, sem) : null
  );
  const [draftMappings, setDraftMappings] = useState<SlotMappingRecord>({});
  const [weeklySchedule, setWeeklySchedule] = useState<WeeklyClassSchedule>(() =>
    readWeeklySchedule(activeBatch.hash)
  );
  const [editorDay, setEditorDay] = useState<WeekdayKey>('monday');

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const todayKey = useMemo(() => formatDateKey(today), [today]);

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [predictAction, setPredictAction] = useState<DayAction>('leave');
  const [rangeStart, setRangeStart] = useState<string | null>(null);
  const [selectedDates, setSelectedDates] = useState<Record<string, DayAction>>({});
  const [customDateClasses, setCustomDateClasses] = useState<
    Record<string, Record<string, 'attend' | 'skip'>>
  >({});
  const [activeCustomDate, setActiveCustomDate] = useState<string | null>(null);

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);

  const customEvents = useMemo<CustomCalendarEvent[]>(() => readCustomEvents(), []);

  const holidayMap = useMemo>(
    () => buildHolidayMap(manifest, manifestCampus, sem),
    [manifest, manifestCampus, sem]
  );

  const { aliases: manifestAliases, ignoredSlots } = useMemo(
    () => extractManifestAliases(manifest),
    [manifest]
  );

  const buildInitialMappings = useCallback(
    (
      payload: SheetTimetablePayload,
      batchName: string | null,
      aliasMap: Record<string, string>,
      ignoreList: string[]
    ): SlotMappingRecord => {
      const saved = readUserSlotMappings(activeBatch.hash);
      const uniqueSlots = getUniqueSheetSlots(payload, batchName, ignoreList);
      const next: SlotMappingRecord = {};
      for (const slotName of uniqueSlots) {
        const resolved = resolveDefaultSubjectHash(slotName, saved, aliasMap, subjects);
        next[slotName] = resolved === undefined ? '' : resolved;
      }
      return next;
    },
    [activeBatch.hash, subjects]
  );

  useEffect(() => {
    let cancelled = false;
    setStep('loading');

    const loadAll = async () => {
      let latestManifest = readCachedManifest();
      try {
        const fetched = await fetchManifest();
        latestManifest = fetched;
        saveCachedManifest(fetched);
      } catch {}

      let fetchedSheet: SheetTimetablePayload | null = null;
      if (sheetCampus) {
        try {
          fetchedSheet = await fetchSheetTimetable(sheetCampus, sem);
        } catch {}
      }

      if (cancelled) return;

      setManifest(latestManifest);
      setSheetPayload(fetchedSheet);

      const { aliases, ignoredSlots: ignoreList } = extractManifestAliases(latestManifest);
      const savedSchedule = readWeeklySchedule(activeBatch.hash);
      const hasSavedClasses = getTotalWeeklyClasses(savedSchedule) > 0;
      const verified = isScheduleVerified(activeBatch.hash);

      setWeeklySchedule(savedSchedule);

      if (fetchedSheet) {
        const savedBatch = sheetCampus ? readSheetBatch(sheetCampus, sem) : null;
        const validBatch =
          savedBatch && fetchedSheet.availableBatches.includes(savedBatch)
            ? savedBatch
            : fetchedSheet.availableBatches.length === 1
              ? fetchedSheet.availableBatches[0]
              : null;

        setSheetBatch(validBatch);
        if (validBatch) {
          setDraftMappings(buildInitialMappings(fetchedSheet, validBatch, aliases, ignoreList));
        }

        if (verified && hasSavedClasses) {
          setStep('predict');
        } else {
          setStep('verify-sheet');
        }
      } else {
        if (hasSavedClasses) {
          setStep('predict');
        } else {
          setStep('edit-schedule');
        }
      }
    };

    loadAll();
    return () => {
      cancelled = true;
    };
  }, [activeBatch.hash, sheetCampus, sem, buildInitialMappings]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (activeCustomDate) {
          setActiveCustomDate(null);
        } else {
          onClose();
        }
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [activeCustomDate, onClose]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const isHolidayDate = useCallback(
    (key: string): string | null => {
      const entries = holidayMap.get(key);
      if (!entries) return null;
      const suspending = entries.find((e) => e.isHoliday);
      return suspending ? suspending.title : null;
    },
    [holidayMap]
  );

  const getSuspendedCustomEvent = useCallback(
    (key: string): CustomCalendarEvent | undefined =>
      customEvents.find((ev) => !ev.hasClasses && isDateInEvent(key, ev)),
    [customEvents]
  );

  const isDateBlocked = useCallback(
    (key: string): boolean => {
      if (parseDateKey(key) < today) return true;
      if (isWeekendDate(key)) return true;
      if (isHolidayDate(key)) return true;
      if (getSuspendedCustomEvent(key)) return true;
      return false;
    },
    [today, isHolidayDate, getSuspendedCustomEvent]
  );

  const getDatesInRange = useCallback(
    (startKey: string, endKey: string): string[] => {
      const d1 = parseDateKey(startKey);
      const d2 = parseDateKey(endKey);
      const start = d1 <= d2 ? d1 : d2;
      const end = d1 <= d2 ? d2 : d1;
      const result: string[] = [];
      const cursor = new Date(start);
      while (cursor <= end) {
        const key = formatDateKey(cursor);
        if (!isDateBlocked(key)) {
          result.push(key);
        }
        cursor.setDate(cursor.getDate() + 1);
      }
      return result;
    },
    [isDateBlocked]
  );

  const getScheduledPeriodsForDate = useCallback(
    (key: string): ScheduledPeriod[] => {
      const weekday = DAY_INDEX_TO_KEY[parseDateKey(key).getDay()];
      if (!weekday) return [];
      const dayMap = weeklySchedule[weekday] || {};
      const nameByHash = new Map(subjects.map((s) => [s.hash, s.name]));
      const periods: ScheduledPeriod[] = [];

      for (const subj of subjects) {
        const count = dayMap[subj.hash] ?? 0;
        for (let i = 0; i < count; i++) {
          periods.push({
            classId: `${subj.hash}_${i}`,
            subjectHash: subj.hash,
            subjectName: count > 1 ? `${subj.name} (Class ${i + 1})` : subj.name,
          });
        }
      }

      for (const [hash, count] of Object.entries(dayMap)) {
        if (nameByHash.has(hash) || count <= 0) continue;
        for (let i = 0; i < count; i++) {
          periods.push({
            classId: `${hash}_${i}`,
            subjectHash: hash,
            subjectName: count > 1 ? `${hash} (Class ${i + 1})` : hash,
          });
        }
      }

      return periods;
    },
    [weeklySchedule, subjects]
  );

  const openCustomDayModal = useCallback(
    (key: string) => {
      setRangeStart(null);
      const periods = getScheduledPeriodsForDate(key);
      setCustomDateClasses((prev) => {
        if (prev[key] && Object.keys(prev[key]).length > 0) return prev;
        const baseAction = selectedDates[key] === 'leave' ? 'skip' : 'attend';
        const nextDay: Record<string, 'attend' | 'skip'> = {};
        for (const p of periods) {
          nextDay[p.classId] = baseAction;
        }
        return { ...prev, [key]: nextDay };
      });
      setActiveCustomDate(key);
    },
    [getScheduledPeriodsForDate, selectedDates]
  );

  function cancelLongPress() {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }

  function handleCellPointerDown(key: string) {
    if (isDateBlocked(key)) return;
    cancelLongPress();
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      openCustomDayModal(key);
    }, 450);
  }

  function handleCellClick(key: string) {
    cancelLongPress();
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    if (isDateBlocked(key)) return;

    if (!rangeStart) {
      setRangeStart(key);
      return;
    }

    const inRange = getDatesInRange(rangeStart, key);
    setCustomDateClasses((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const ds of inRange) {
        if (next[ds]) {
          delete next[ds];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    setSelectedDates((prev) => {
      const next = { ...prev };
      for (const ds of inRange) {
        next[ds] = predictAction;
      }
      return next;
    });
    setRangeStart(null);
  }

  function handleSelectSheetBatch(batchName: string) {
    setSheetBatch(batchName);
    if (sheetCampus) {
      saveSheetBatch(sheetCampus, sem, batchName);
    }
    if (sheetPayload) {
      setDraftMappings(
        buildInitialMappings(sheetPayload, batchName, manifestAliases, ignoredSlots)
      );
    }
  }

  function handleConfirmSheetMappings() {
    if (!sheetPayload) return;
    const cleaned: SlotMappingRecord = {};
    for (const [slotName, val] of Object.entries(draftMappings)) {
      cleaned[slotName] = val === '' || val === null ? null : val;
    }
    const generated = buildScheduleFromSheet(sheetPayload, sheetBatch, cleaned, ignoredSlots);
    saveUserSlotMappings(activeBatch.hash, cleaned);
    saveWeeklySchedule(activeBatch.hash, generated);
    markScheduleVerified(activeBatch.hash);
    setWeeklySchedule(generated);
    setStep('predict');
  }

  function adjustEditorSubjectCount(day: WeekdayKey, subjectHash: string, delta: number) {
    setWeeklySchedule((prev) => {
      const current = prev[day]?.[subjectHash] ?? 0;
      const nextCount = Math.max(0, Math.min(6, current + delta));
      const nextDay = { ...(prev[day] || {}) };
      if (nextCount === 0) {
        delete nextDay[subjectHash];
      } else {
        nextDay[subjectHash] = nextCount;
      }
      return { ...prev, [day]: nextDay };
    });
  }

  function handleSaveManualSchedule() {
    saveWeeklySchedule(activeBatch.hash, weeklySchedule);
    markScheduleVerified(activeBatch.hash);
    setStep('predict');
  }

  function stepMonth(delta: number) {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  }

  function jumpToToday() {
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
  }

  function clearSimulation() {
    setSelectedDates({});
    setCustomDateClasses({});
    setRangeStart(null);
    setActiveCustomDate(null);
  }

  const calendarCells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const startOffset = (first.getDay() + 6) % 7;
    const gridStart = new Date(viewYear, viewMonth, 1 - startOffset);
    return Array.from({ length: 42 }, (_, idx) => {
      const date = new Date(gridStart);
      date.setDate(gridStart.getDate() + idx);
      const key = formatDateKey(date);
      return {
        date,
        key,
        inMonth: date.getMonth() === viewMonth,
        isWeekend: date.getDay() === 0 || date.getDay() === 6,
      };
    });
  }, [viewYear, viewMonth]);

  const activeDateKeys = useMemo(
    () =>
      Array.from(new Set([...Object.keys(selectedDates), ...Object.keys(customDateClasses)])),
    [selectedDates, customDateClasses]
  );

  const subjectProjections = useMemo(() => {
    return displaySubjects.map((item) => {
      let currentAttended = 0;
      let currentHeld = 0;
      for (const h of item.hashes) {
        const stat = statsMap.get(h);
        if (stat) {
          currentAttended += stat.attended;
          currentHeld += stat.held;
        }
      }

      let simAttended = 0;
      let simHeld = 0;

      for (const dateKey of activeDateKeys) {
        if (isDateBlocked(dateKey)) continue;
        const weekday = DAY_INDEX_TO_KEY[parseDateKey(dateKey).getDay()];
        if (!weekday) continue;

        const customOverrides = customDateClasses[dateKey];
        if (customOverrides && Object.keys(customOverrides).length > 0) {
          for (const h of item.hashes) {
            const count = weeklySchedule[weekday]?.[h] ?? 0;
            for (let i = 0; i < count; i++) {
              const status = customOverrides[`${h}_${i}`] ?? 'attend';
              simHeld += 1;
              if (status === 'attend') simAttended += 1;
            }
          }
        } else if (selectedDates[dateKey]) {
          const action = selectedDates[dateKey];
          let count = 0;
          for (const h of item.hashes) {
            count += weeklySchedule[weekday]?.[h] ?? 0;
          }
          if (count > 0) {
            simHeld += count;
            if (action === 'attend') simAttended += count;
          }
        }
      }

      const baseMetrics = computeMetrics(currentAttended, currentHeld, threshold);
      const projAttended = currentAttended + simAttended;
      const projHeld = currentHeld + simHeld;
      const projMetrics = computeMetrics(projAttended, projHeld, threshold);
      const delta =
        baseMetrics.pct !== null && projMetrics.pct !== null
          ? projMetrics.pct - baseMetrics.pct
          : 0;

      return {
        item,
        simAttended,
        simSkipped: simHeld - simAttended,
        simHeld,
        baseMetrics,
        projMetrics,
        delta,
      };
    });
  }, [
    displaySubjects,
    statsMap,
    activeDateKeys,
    isDateBlocked,
    customDateClasses,
    selectedDates,
    weeklySchedule,
    threshold,
  ]);

  const overallProjection = useMemo(() => {
    const addedAttended = subjectProjections.reduce((sum, r) => sum + r.simAttended, 0);
    const addedHeld = subjectProjections.reduce((sum, r) => sum + r.simHeld, 0);
    const projAttended = overall.totalAttended + addedAttended;
    const projHeld = overall.totalHeld + addedHeld;
    const projMetrics = computeMetrics(projAttended, projHeld, threshold);
    const delta =
      overall.pct !== null && projMetrics.pct !== null ? projMetrics.pct - overall.pct : 0;
    return {
      projMetrics,
      addedAttended,
      addedSkipped: addedHeld - addedAttended,
      addedHeld,
      delta,
    };
  }, [subjectProjections, overall, threshold]);

  const sheetUniqueSlots = useMemo(() => {
    if (!sheetPayload) return [];
    return getUniqueSheetSlots(sheetPayload, sheetBatch, ignoredSlots);
  }, [sheetPayload, sheetBatch, ignoredSlots]);

  const monthHeading = new Date(viewYear, viewMonth, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  const activeDayPeriods = useMemo(
    () => (activeCustomDate ? getScheduledPeriodsForDate(activeCustomDate) : []),
    [activeCustomDate, getScheduledPeriodsForDate]
  );

  const totalWeeklyCount = useMemo(
    () => getTotalWeeklyClasses(weeklySchedule),
    [weeklySchedule]
  );

  return (
    <motion.div
      className="predict-overlay omen-shell"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 14 }}
      transition={FLUID_SPRING}
    >
      <div className="predict-topbar">
        <div className="predict-topbar-left">
          <button
            type="button"
            className="detail-back pressable"
            onClick={onClose}
          >
            <ArrowLeft size={15} />
            <span>Back to Omen</span>
          </button>
          <span className="predict-topbar-divider" aria-hidden="true" />
          <span className="predict-topbar-title">Predict Attendance</span>
          <span className="predict-cutoff-pill">{threshold}% cutoff</span>
        </div>

        <div className="predict-topbar-right">
          {step === 'predict' && (activeDateKeys.length > 0 || rangeStart) && (
            <button
              type="button"
              className="omen-reset-btn pressable"
              onClick={clearSimulation}
            >
              <RotateCcw size={13} />
              <span>Clear ({activeDateKeys.length})</span>
            </button>
          )}
          <button
            type="button"
            className="omen-refresh-btn pressable"
            aria-label="Close predictor"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="predict-scroll">
        <div className="predict-container">
          {step === 'loading' && (
            <div className="omen-glass-card omen-empty">
              Checking timetable and schedule…
            </div>
          )}

          {step === 'verify-sheet' && sheetPayload && (
            <motion.div
              className="predict-setup-stack"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={TACTILE_SPRING}
            >
              <header className="omen-heading-copy">
                <span className="omen-kicker">STEP 1 · GOOGLE SHEET TIMETABLE</span>
                <h2 className="omen-title">Verify Subject Mappings</h2>
                <p className="omen-subtitle">
                  Confirm how each timetable slot links to your enrolled courses before predicting.
                </p>
              </header>

              {sheetPayload.availableBatches.length > 0 && (
                <div className="omen-glass-card predict-batch-card">
                  <span className="omen-micro-label">YOUR SECTION</span>
                  <div className="predict-batch-pills">
                    {sheetPayload.availableBatches.map((b) => (
                      <button
                        key={b}
                        type="button"
                        className={`detail-pill${sheetBatch === b ? ' is-active' : ''}`}
                        onClick={() => handleSelectSheetBatch(b)}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {sheetBatch || sheetPayload.availableBatches.length === 0 ? (
                <div className="omen-glass-card predict-mapping-card">
                  <div className="predict-mapping-head">
                    <span>TIMETABLE SLOT</span>
                    <span>ENROLLED SUBJECT</span>
                  </div>

                  <div className="predict-mapping-list">
                    {sheetUniqueSlots.map((slotName) => {
                      const val = draftMappings[slotName] ?? '';
                      const isUnmatched = val === '';
                      return (
                        <div
                          key={slotName}
                          className={`predict-mapping-row${isUnmatched ? ' is-unmatched' : ''}`}
                        >
                          <div className="predict-mapping-slot">
                            <span className="predict-mapping-name">{slotName}</span>
                            {isUnmatched && (
                              <span className="predict-unmatched-tag">Needs selection</span>
                            )}
                          </div>

                          <select
                            aria-label={`Map ${slotName}`}
                            className="predict-mapping-select"
                            value={val === null ? '__IGNORE__' : val}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setDraftMappings((prev) => ({
                                ...prev,
                                [slotName]: nextVal === '__IGNORE__' ? null : nextVal,
                              }));
                            }}
                          >
                            <option value="">Select subject…</option>
                            {subjects.map((s) => (
                              <option key={s.hash} value={s.hash}>
                                {s.name}
                              </option>
                            ))}
                            <option value="__IGNORE__">Ignore (not a class)</option>
                          </select>
                        </div>
                      );
                    })}
                  </div>

                  <div className="predict-setup-actions">
                    <button
                      type="button"
                      className="btn-secondary pressable"
                      style={{ width: 'auto', padding: '0 18px' }}
                      onClick={() => setStep('edit-schedule')}
                    >
                      Set Manually Instead
                    </button>
                    <button
                      type="button"
                      className="btn-primary pressable"
                      style={{ width: 'auto', padding: '0 22px' }}
                      onClick={handleConfirmSheetMappings}
                    >
                      <Check size={15} />
                      <span>Confirm &amp; Continue</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="omen-glass-card omen-empty">
                  Select your section above to review slot mappings.
                </div>
              )}
            </motion.div>
          )}

          {step === 'edit-schedule' && (
            <motion.div
              className="predict-setup-stack"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={TACTILE_SPRING}
            >
              <header className="omen-heading-copy">
                <span className="omen-kicker">WEEKLY SCHEDULE</span>
                <h2 className="omen-title">Classes Per Weekday</h2>
                <p className="omen-subtitle">
                  Set how many classes of each subject you have from Monday to Saturday.
                </p>
              </header>

              <div className="omen-glass-card predict-editor-card">
                <div className="predict-day-tabs" role="tablist" aria-label="Weekday">
                  {WEEKDAY_KEYS.map((day) => {
                    const count = getDayTotalClasses(weeklySchedule, day);
                    const isActive = editorDay === day;
                    return (
                      <button
                        key={day}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        className={`predict-day-tab${isActive ? ' is-active' : ''}`}
                        onClick={() => setEditorDay(day)}
                      >
                        <span>{WEEKDAY_LABELS[day].short}</span>
                        <span className="predict-day-badge">{count}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="predict-editor-list">
                  {subjects.map((subj) => {
                    const count = weeklySchedule[editorDay]?.[subj.hash] ?? 0;
                    return (
                      <div key={subj.hash} className="predict-editor-row">
                        <div className="predict-editor-copy">
                          <span className="predict-editor-name">{subj.name}</span>
                          {subj.fullName && subj.fullName !== subj.name && (
                            <span className="omen-subject-sub">{subj.fullName}</span>
                          )}
                        </div>

                        <div className="omen-stepper-group">
                          <button
                            type="button"
                            className="omen-step-btn pressable"
                            aria-label={`Remove ${subj.name} on ${WEEKDAY_LABELS[editorDay].full}`}
                            disabled={count === 0}
                            onClick={() => adjustEditorSubjectCount(editorDay, subj.hash, -1)}
                          >
                            <Minus size={12} />
                          </button>
                          <span className="omen-step-val">
                            {count > 0 ? `+${count}` : '0'}
                          </span>
                          <button
                            type="button"
                            className="omen-step-btn pressable"
                            aria-label={`Add ${subj.name} on ${WEEKDAY_LABELS[editorDay].full}`}
                            disabled={count >= 6}
                            onClick={() => adjustEditorSubjectCount(editorDay, subj.hash, 1)}
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="predict-setup-actions">
                  <span className="omen-subject-sub">
                    {totalWeeklyCount} weekly {totalWeeklyCount === 1 ? 'class' : 'classes'} total
                  </span>
                  <div className="predict-action-cluster">
                    {sheetPayload && (
                      <button
                        type="button"
                        className="btn-secondary pressable"
                        style={{ width: 'auto', padding: '0 16px' }}
                        onClick={() => setStep('verify-sheet')}
                      >
                        Use Google Sheet
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-primary pressable"
                      style={{ width: 'auto', padding: '0 22px' }}
                      disabled={totalWeeklyCount === 0}
                      onClick={handleSaveManualSchedule}
                    >
                      <Check size={15} />
                      <span>Save &amp; Predict</span>
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {step === 'predict' && (
            <div className="predict-workspace">
              <div className="predict-left-col">
                <section className="omen-glass-card predict-overall-card">
                  <div className="predict-overall-pair">
                    <div className="predict-overall-col">
                      <span className="omen-micro-label">CURRENT</span>
                      <span className="predict-overall-num">{overall.pctDisplay}</span>
                      <span className="omen-subject-sub">{overall.record}</span>
                    </div>

                    <ArrowRight size={16} className="omen-sim-arrow" />

                    <div className="predict-overall-col is-right">
                      <span className="omen-micro-label">PROJECTED</span>
                      <div className="predict-overall-val-row">
                        <span
                          className={`predict-overall-num${
                            (overallProjection.projMetrics.need ?? 0) > 0
                              ? ' is-need'
                              : ' is-merit'
                          }`}
                        >
                          {overallProjection.projMetrics.pctDisplay}
                        </span>
                        {overallProjection.addedHeld > 0 &&
                          Math.abs(overallProjection.delta) >= 0.05 && (
                            <span
                              className={`omen-sim-delta${
                                overallProjection.delta >= 0 ? ' is-up' : ' is-down'
                              }`}
                            >
                              {overallProjection.delta >= 0 ? '+' : ''}
                              {overallProjection.delta.toFixed(1)}%
                            </span>
                          )}
                      </div>
                      <span className="omen-subject-sub">
                        {overallProjection.projMetrics.record}
                      </span>
                    </div>
                  </div>
                </section>

                <section className="omen-glass-card predict-cal-card">
                  <div className="predict-mode-bar">
                    <div className="omen-threshold-toggle" role="tablist" aria-label="Selection mode">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={predictAction === 'leave'}
                        className={`omen-threshold-btn pressable${
                          predictAction === 'leave' ? ' is-active' : ''
                        }`}
                        onClick={() => {
                          setPredictAction('leave');
                          setRangeStart(null);
                        }}
                      >
                        Skip Days
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={predictAction === 'attend'}
                        className={`omen-threshold-btn pressable${
                          predictAction === 'attend' ? ' is-active' : ''
                        }`}
                        onClick={() => {
                          setPredictAction('attend');
                          setRangeStart(null);
                        }}
                      >
                        Attend Days
                      </button>
                    </div>

                    <div className="cal-nav-group">
                      <button
                        type="button"
                        className="tt-nav-arrow pressable"
                        aria-label="Previous month"
                        onClick={() => stepMonth(-1)}
                      >
                        <ChevronLeft size={15} />
                      </button>
                      <button
                        type="button"
                        className="tt-nav-arrow pressable"
                        aria-label="Current month"
                        onClick={jumpToToday}
                      >
                        <CircleDot size={13} />
                      </button>
                      <button
                        type="button"
                        className="tt-nav-arrow pressable"
                        aria-label="Next month"
                        onClick={() => stepMonth(1)}
                      >
                        <ChevronRight size={15} />
                      </button>
                    </div>
                  </div>

                  <div className="predict-cal-subhead">
                    <span className="predict-month-label">{monthHeading}</span>
                    <span className="predict-hint">
                      {rangeStart
                        ? 'Select end date (or click same date for 1 day)'
                        : 'Click From date, then To date · Hold or right-click a day for specific classes'}
                    </span>
                  </div>

                  <div className="cal-weekdays">
                    {WEEKDAY_HEADERS.map((d, idx) => (
                      <span
                        key={idx}
                        className={`cal-weekday${idx >= 5 ? ' is-weekend' : ''}`}
                      >
                        {d}
                      </span>
                    ))}
                  </div>

                  <div className="predict-cal-grid">
                    {calendarCells.map((cell) => {
                      const isPast = cell.date < today;
                      const holidayName = isHolidayDate(cell.key);
                      const suspendedEv = getSuspendedCustomEvent(cell.key);
                      const blocked =
                        !cell.inMonth || isPast || cell.isWeekend || Boolean(holidayName || suspendedEv);
                      const isToday = cell.key === todayKey;
                      const isAnchor = rangeStart === cell.key;
                      const customMap = customDateClasses[cell.key];
                      const hasCustom = Boolean(customMap && Object.keys(customMap).length > 0);
                      const dayAction = selectedDates[cell.key];

                      const customAttend = hasCustom
                        ? Object.values(customMap).filter((v) => v === 'attend').length
                        : 0;
                      const customSkip = hasCustom
                        ? Object.values(customMap).filter((v) => v === 'skip').length
                        : 0;

                      const classes = [
                        'predict-day-cell',
                        !cell.inMonth ? 'is-outside' : '',
                        isPast && cell.inMonth ? 'is-past' : '',
                        cell.isWeekend && cell.inMonth ? 'is-weekend' : '',
                        holidayName || suspendedEv ? 'is-holiday' : '',
                        isToday ? 'is-today' : '',
                        isAnchor ? 'is-anchor' : '',
                        !hasCustom && dayAction === 'leave' ? 'is-skip' : '',
                        !hasCustom && dayAction === 'attend' ? 'is-attend' : '',
                        hasCustom ? 'is-custom-day' : '',
                      ]
                        .filter(Boolean)
                        .join(' ');

                      return (
                        <button
                          key={cell.key}
                          type="button"
                          disabled={blocked}
                          title={holidayName || suspendedEv?.title || undefined}
                          className={classes}
                          onPointerDown={() => handleCellPointerDown(cell.key)}
                          onPointerUp={cancelLongPress}
                          onPointerLeave={cancelLongPress}
                          onClick={() => handleCellClick(cell.key)}
                          onContextMenu={(e) => {
                            if (blocked) return;
                            e.preventDefault();
                            cancelLongPress();
                            openCustomDayModal(cell.key);
                          }}
                        >
                          <span>{cell.date.getDate()}</span>
                          {hasCustom && (
                            <span className="predict-custom-dots">
                              {customAttend > 0 && <span className="predict-dot is-attend" />}
                              {customSkip > 0 && <span className="predict-dot is-skip" />}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="cal-legend">
                    <span className="predict-legend-item is-skip">Skip</span>
                    <span className="predict-legend-item is-attend">Attend</span>
                    <span className="predict-legend-item is-holiday">Holiday / Off</span>
                    <span className="predict-legend-item is-custom">Custom Day</span>
                  </div>
                </section>
              </div>

              <div className="predict-right-col">
                <section className="omen-glass-card predict-impact-card">
                  <div className="predict-impact-head">
                    <span className="omen-micro-label">SUBJECT IMPACT</span>
                    <span className="omen-subject-sub">
                      {activeDateKeys.length > 0
                        ? `${activeDateKeys.length} day${activeDateKeys.length > 1 ? 's' : ''} simulated`
                        : 'Select dates to simulate'}
                    </span>
                  </div>

                  <div className="predict-impact-list">
                    {subjectProjections.map(
                      ({ item, simAttended, simSkipped, simHeld, baseMetrics, projMetrics, delta }) => {
                        const isShort = (projMetrics.need ?? 0) > 0;
                        const isEmpty = projMetrics.pct === null;

                        return (
                          <div key={item.id} className="predict-impact-row">
                            <div className="predict-impact-left">
                              <span className="predict-impact-name">{item.name}</span>
                              {item.isCombined && (
                                <span className="omen-subject-sub">{item.fullName}</span>
                              )}
                              <div className="predict-impact-records">
                                <span>{baseMetrics.record}</span>
                                {simHeld > 0 && (
                                  <>
                                    <ArrowRight size={11} />
                                    <strong>{projMetrics.record}</strong>
                                    {simAttended > 0 && (
                                      <span className="predict-chip is-attend">
                                        +{simAttended} att
                                      </span>
                                    )}
                                    {simSkipped > 0 && (
                                      <span className="predict-chip is-skip">
                                        -{simSkipped} skip
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="predict-impact-right">
                              <div className="predict-impact-pct-row">
                                <span
                                  className={`predict-impact-pct${
                                    isEmpty ? '' : isShort ? ' is-need' : ' is-merit'
                                  }`}
                                >
                                  {projMetrics.pctDisplay}
                                </span>
                                {simHeld > 0 && Math.abs(delta) >= 0.05 && (
                                  <span
                                    className={`omen-sim-delta${delta >= 0 ? ' is-up' : ' is-down'}`}
                                  >
                                    {delta >= 0 ? '+' : ''}
                                    {delta.toFixed(1)}%
                                  </span>
                                )}
                              </div>

                              {isEmpty ? (
                                <span className="omen-badge is-neutral">—</span>
                              ) : isShort ? (
                                <span className="omen-badge is-need">
                                  Required · {projMetrics.needDisplay}
                                </span>
                              ) : (
                                <span className="omen-badge is-merit">
                                  Buffer · {projMetrics.skipDisplay}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      }
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}

          {step === 'predict' && (
            <footer className="predict-footer-bar">
              <button
                type="button"
                className="btn-secondary pressable"
                style={{ width: 'auto', padding: '0 16px', height: 40 }}
                onClick={() => setStep('edit-schedule')}
              >
                <SlidersHorizontal size={14} />
                <span>Modify Weekly Schedule ({totalWeeklyCount}/wk)</span>
              </button>

              {sheetPayload && (
                <button
                  type="button"
                  className="btn-secondary pressable"
                  style={{ width: 'auto', padding: '0 16px', height: 40 }}
                  onClick={() => {
                    if (sheetBatch) {
                      setDraftMappings(
                        buildInitialMappings(
                          sheetPayload,
                          sheetBatch,
                          manifestAliases,
                          ignoredSlots
                        )
                      );
                    }
                    setStep('verify-sheet');
                  }}
                >
                  <CalendarIcon size={14} />
                  <span>Verify Sheet Mappings</span>
                </button>
              )}
            </footer>
          )}
        </div>
      </div>

      <AnimatePresence>
        {activeCustomDate && (
          <motion.div
            className="combine-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setActiveCustomDate(null);
            }}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Customize day classes"
              className="combine-modal"
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.98 }}
              transition={TACTILE_SPRING}
            >
              <div className="combine-modal-head">
                <div>
                  <h3 className="combine-modal-title">
                    {formatReadableDate(activeCustomDate)}
                  </h3>
                  <p className="combine-modal-sub">
                    {activeDayPeriods.length}{' '}
                    {activeDayPeriods.length === 1 ? 'class' : 'classes'} scheduled
                  </p>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Close day customizer"
                  onClick={() => setActiveCustomDate(null)}
                >
                  <X size={15} />
                </button>
              </div>

              {activeDayPeriods.length > 1 && (
                <div className="predict-bulk-row">
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      const next: Record<string, 'attend' | 'skip'> = {};
                      for (const p of activeDayPeriods) next[p.classId] = 'attend';
                      setCustomDateClasses((prev) => ({ ...prev, [activeCustomDate]: next }));
                    }}
                  >
                    Attend All
                  </button>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      const next: Record<string, 'attend' | 'skip'> = {};
                      for (const p of activeDayPeriods) next[p.classId] = 'skip';
                      setCustomDateClasses((prev) => ({ ...prev, [activeCustomDate]: next }));
                    }}
                  >
                    Skip All
                  </button>
                </div>
              )}

              <div className="predict-custom-list">
                {activeDayPeriods.length === 0 ? (
                  <p className="lecture-assets-empty">
                    No classes scheduled for this weekday.
                  </p>
                ) : (
                  activeDayPeriods.map((period) => {
                    const status =
                      customDateClasses[activeCustomDate]?.[period.classId] ?? 'attend';
                    return (
                      <div key={period.classId} className="predict-custom-row">
                        <span className="predict-custom-name">{period.subjectName}</span>
                        <div className="predict-custom-toggle">
                          <button
                            type="button"
                            className={`predict-mini-btn${status === 'attend' ? ' is-attend' : ''}`}
                            onClick={() =>
                              setCustomDateClasses((prev) => ({
                                ...prev,
                                [activeCustomDate]: {
                                  ...(prev[activeCustomDate] || {}),
                                  [period.classId]: 'attend',
                                },
                              }))
                            }
                          >
                            Attend
                          </button>
                          <button
                            type="button"
                            className={`predict-mini-btn${status === 'skip' ? ' is-skip' : ''}`}
                            onClick={() =>
                              setCustomDateClasses((prev) => ({
                                ...prev,
                                [activeCustomDate]: {
                                  ...(prev[activeCustomDate] || {}),
                                  [period.classId]: 'skip',
                                },
                              }))
                            }
                          >
                            Skip
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="predict-setup-actions">
                <button
                  type="button"
                  className="text-link"
                  onClick={() => {
                    setCustomDateClasses((prev) => {
                      const next = { ...prev };
                      delete next[activeCustomDate];
                      return next;
                    });
                    setActiveCustomDate(null);
                  }}
                >
                  Reset Day
                </button>
                <button
                  type="button"
                  className="btn-primary pressable"
                  style={{ width: 'auto', padding: '0 22px', height: 40 }}
                  onClick={() => setActiveCustomDate(null)}
                >
                  Done
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

```

---

### 3. `frontend/src/styling/predict.css`

```css
.predict-overlay {
  position: fixed;
  inset: 0;
  z-index: 55;
  background-color: var(--bg);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.predict-topbar {
  height: 54px;
  padding: 0 clamp(1.25rem, 4vw, 2.5rem);
  border-bottom: 1px solid var(--om-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-shrink: 0;
}

.predict-topbar-left,
.predict-topbar-right {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.predict-topbar-divider {
  width: 1px;
  height: 16px;
  background-color: var(--om-border-strong);
}

.predict-topbar-title {
  font-family: var(--font-display);
  font-size: 1.05rem;
  font-weight: 500;
  color: var(--om-ink);
}

.predict-cutoff-pill {
  font-size: 0.72rem;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--om-border);
  background: var(--om-surface-subtle);
  color: var(--om-ink-secondary);
}

.predict-scroll {
  flex: 1;
  overflow-y: auto;
  padding: clamp(1.5rem, 3.5vw, 2.5rem) clamp(1.5rem, 4vw, 3rem);
}

.predict-container {
  width: 100%;
  max-width: 1100px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.predict-setup-stack {
  max-width: 740px;
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.predict-batch-card {
  padding: 1.2rem 1.4rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.predict-batch-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
}

.predict-mapping-card,
.predict-editor-card {
  padding: 1.35rem 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.predict-mapping-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(200px, 0.9fr);
  gap: 1rem;
  font-size: 0.68rem;
  font-weight: 600;
  letter-spacing: 0.12em;
  color: var(--om-ink-tertiary);
  padding-bottom: 0.6rem;
  border-bottom: 1px solid var(--om-border);
}

.predict-mapping-list,
.predict-editor-list {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.predict-mapping-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(200px, 0.9fr);
  align-items: center;
  gap: 1rem;
  padding: 0.65rem 0.85rem;
  border-radius: var(--radius-control);
  border: 1px solid var(--om-border);
  background: var(--om-surface-input);
}

.predict-mapping-row.is-unmatched {
  border-color: var(--om-need-border);
  background: var(--om-need-bg);
}

.predict-mapping-slot {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.predict-mapping-name,
.predict-editor-name {
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--om-ink);
}

.predict-unmatched-tag {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--om-need-ink);
}

.predict-mapping-select {
  height: 38px;
  padding: 0 10px;
  border-radius: var(--radius-control);
  border: 1px solid var(--om-border-strong);
  background: var(--om-surface-solid);
  color: var(--om-ink);
  font-family: var(--font-sans);
  font-size: 0.85rem;
}

.predict-day-tabs {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 0.4rem;
}

.predict-day-tab {
  border: 1px solid var(--om-border);
  background: var(--om-surface-input);
  color: var(--om-ink-secondary);
  padding: 0.6rem 0.5rem;
  border-radius: var(--radius-control);
  font-size: 0.82rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
}

.predict-day-tab.is-active {
  background: var(--om-ink);
  color: var(--ink-inverse);
  border-color: transparent;
}

.predict-day-badge {
  font-size: 0.72rem;
  opacity: 0.75;
}

.predict-editor-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.7rem 0.9rem;
  border-radius: var(--radius-control);
  border: 1px solid var(--om-border);
  background: var(--om-surface-input);
}

.predict-editor-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.predict-setup-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--om-border);
  flex-wrap: wrap;
}

.predict-action-cluster {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.predict-workspace {
  display: grid;
  grid-template-columns: minmax(340px, 1fr) minmax(0, 1.15fr);
  gap: 1.35rem;
  align-items: start;
}

.predict-left-col,
.predict-right-col {
  display: flex;
  flex-direction: column;
  gap: 1.15rem;
}

.predict-overall-card {
  padding: 1.25rem 1.5rem;
}

.predict-overall-pair {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.predict-overall-col {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.predict-overall-col.is-right {
  align-items: flex-end;
}

.predict-overall-val-row {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
}

.predict-overall-num {
  font-family: var(--font-display);
  font-size: 2rem;
  font-weight: 500;
  line-height: 1;
  color: var(--om-ink);
  font-variant-numeric: lining-nums tabular-nums;
}

.predict-overall-num.is-need {
  color: var(--om-need-ink);
}

.predict-overall-num.is-merit {
  color: var(--om-merit-ink);
}

.predict-cal-card {
  padding: 1.35rem 1.45rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.predict-mode-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.predict-cal-subhead {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.predict-month-label {
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--om-ink);
}

.predict-hint {
  font-size: 0.76rem;
  color: var(--om-ink-tertiary);
}

.predict-cal-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 0.35rem;
}

.predict-day-cell {
  position: relative;
  height: 44px;
  border-radius: 0.7rem;
  border: 1px solid var(--om-border);
  background: var(--om-surface-input);
  color: var(--om-ink);
  font-size: 0.86rem;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: transform 100ms ease, background-color 140ms ease, border-color 140ms ease;
}

.predict-day-cell:hover:not(:disabled) {
  border-color: var(--om-accent-line);
  background: var(--om-accent-soft);
}

.predict-day-cell:active:not(:disabled) {
  transform: scale(0.94);
}

.predict-day-cell:disabled {
  cursor: default;
}

.predict-day-cell.is-outside,
.predict-day-cell.is-past {
  opacity: 0.3;
  border-color: transparent;
  background: transparent;
}

.predict-day-cell.is-weekend {
  opacity: 0.45;
  color: var(--om-ink-tertiary);
  background: transparent;
}

.predict-day-cell.is-holiday {
  opacity: 0.85;
  background: var(--om-need-bg);
  border-color: var(--om-need-border);
  color: var(--om-need-ink);
}

.predict-day-cell.is-today {
  border-color: var(--om-accent-line);
}

.predict-day-cell.is-anchor {
  outline: 2px solid var(--om-ink);
  outline-offset: 2px;
}

.predict-day-cell.is-skip {
  background: var(--om-need-ink);
  border-color: transparent;
  color: #ffffff;
}

.predict-day-cell.is-attend {
  background: var(--om-merit-ink);
  border-color: transparent;
  color: #ffffff;
}

.predict-day-cell.is-custom-day {
  border-color: var(--om-accent-line);
  background: var(--om-accent-soft);
}

.predict-custom-dots {
  position: absolute;
  bottom: 4px;
  display: inline-flex;
  gap: 3px;
}

.predict-dot {
  width: 5px;
  height: 5px;
  border-radius: var(--radius-pill);
}

.predict-dot.is-attend {
  background-color: var(--om-merit-ink);
}

.predict-dot.is-skip {
  background-color: var(--om-need-ink);
}

.predict-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.74rem;
  color: var(--om-ink-tertiary);
}

.predict-legend-item::before {
  content: '';
  width: 8px;
  height: 8px;
  border-radius: var(--radius-pill);
}

.predict-legend-item.is-skip::before {
  background-color: var(--om-need-ink);
}

.predict-legend-item.is-attend::before {
  background-color: var(--om-merit-ink);
}

.predict-legend-item.is-holiday::before {
  background-color: var(--om-need-border);
}

.predict-legend-item.is-custom::before {
  background-color: var(--om-accent);
}

.predict-impact-card {
  padding: 1.35rem 1.45rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.predict-impact-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.predict-impact-list {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.predict-impact-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.9rem 1.05rem;
  border-radius: 1rem;
  border: 1px solid var(--om-border);
  background: var(--om-surface-input);
}

.predict-impact-left {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.predict-impact-name {
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--om-ink);
}

.predict-impact-records {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 0.78rem;
  color: var(--om-ink-tertiary);
  font-variant-numeric: tabular-nums;
}

.predict-chip {
  font-size: 0.68rem;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
}

.predict-chip.is-attend {
  color: var(--om-merit-ink);
  background: var(--om-merit-bg);
}

.predict-chip.is-skip {
  color: var(--om-need-ink);
  background: var(--om-need-bg);
}

.predict-impact-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
  flex-shrink: 0;
}

.predict-impact-pct-row {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
}

.predict-impact-pct {
  font-family: var(--font-display);
  font-size: 1.35rem;
  font-weight: 600;
  line-height: 1;
  color: var(--om-ink);
}

.predict-impact-pct.is-need {
  color: var(--om-need-ink);
}

.predict-impact-pct.is-merit {
  color: var(--om-merit-ink);
}

.predict-footer-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  flex-wrap: wrap;
  padding-top: 0.5rem;
}

.predict-bulk-row {
  display: flex;
  justify-content: flex-end;
  gap: 1rem;
}

.predict-custom-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  max-height: 45vh;
  overflow-y: auto;
}

.predict-custom-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.65rem 0.85rem;
  border-radius: var(--radius-control);
  border: 1px solid var(--om-border);
  background: var(--bg);
}

.predict-custom-name {
  font-size: 0.86rem;
  font-weight: 500;
  color: var(--ink);
  min-width: 0;
}

.predict-custom-toggle {
  display: inline-flex;
  gap: 4px;
  flex-shrink: 0;
}

.predict-mini-btn {
  border: 1px solid var(--hairline-strong);
  background: transparent;
  color: var(--ink-secondary);
  font-size: 0.72rem;
  font-weight: 600;
  padding: 5px 11px;
  border-radius: var(--radius-pill);
}

.predict-mini-btn.is-attend {
  background: var(--om-merit-ink);
  border-color: transparent;
  color: #ffffff;
}

.predict-mini-btn.is-skip {
  background: var(--om-need-ink);
  border-color: transparent;
  color: #ffffff;
}

@media (max-width: 920px) {
  .predict-workspace {
    grid-template-columns: 1fr;
  }
}

```

---

### 4. Wire the **Predict** Button in `OmenScreen.tsx`, `omen.css`, and `main.tsx`

1. **`frontend/src/main.tsx`**: Add:

```tsx
import './styling/predict.css';

```

2. **`frontend/src/screens/OmenScreen.tsx`**:
* Import `Calendar as CalendarIcon` from `lucide-react` and `PredictScreen` from `./PredictScreen`.
* Add `const [predictOpen, setPredictOpen] = useState(false);` inside `OmenScreen`.
* Inside `.omen-controls` (right before `.omen-threshold-toggle`), add the **Predict** button:



```tsx
              <button
                type="button"
                className="omen-predict-btn pressable"
                disabled={!activeBatch}
                onClick={() => setPredictOpen(true)}
              >
                <CalendarIcon size={14} />
                <span>Predict</span>
              </button>

```

* Right before the closing `</main>` tag of `OmenScreen.tsx`, render the full-screen Predict overlay:

```tsx
      <AnimatePresence>
        {predictOpen && activeBatch && (
          <PredictScreen
            activeBatch={activeBatch}
            threshold={threshold}
            overall={overall}
            displaySubjects={displaySubjects}
            statsMap={statsMap}
            onClose={() => setPredictOpen(false)}
          />
        )}
      </AnimatePresence>

```

3. **`frontend/src/styling/omen.css`** (append):

```css
.omen-predict-btn {
  height: 34px;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--om-accent-line);
  background: var(--om-accent-soft);
  color: var(--om-accent-text);
  font-size: 0.78rem;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: background-color 150ms ease, filter 150ms ease;
}

.omen-predict-btn:hover:not(:disabled) {
  filter: brightness(1.08);
}

.omen-predict-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

```
