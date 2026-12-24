import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Crosshair,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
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
  return parseDateKey(key).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  });
}

function formatShortDay(key: string): string {
  return parseDateKey(key).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
}

function handleCardPointerMove(e: React.MouseEvent<HTMLElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 100;
  const y = ((e.clientY - rect.top) / rect.height) * 100;
  e.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--spot-opacity', '1');
}

function handleCardPointerLeave(e: React.MouseEvent<HTMLElement>) {
  e.currentTarget.style.setProperty('--spot-opacity', '0');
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
  const [stepHistory, setStepHistory] = useState<PredictStep[]>([]);
  const previousStep = stepHistory.length > 0 ? stepHistory[stepHistory.length - 1] : null;
  const isTauri =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    const syncFullscreen = () => {
      getCurrentWindow()
        .isFullscreen()
        .then((full) => {
          if (!cancelled) setIsFullscreen(full);
        })
        .catch(() => {});
    };
    syncFullscreen();
    window.addEventListener('resize', syncFullscreen);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', syncFullscreen);
    };
  }, [isTauri]);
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
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const [selectedDates, setSelectedDates] = useState<Record<string, DayAction>>({});
  const [customDateClasses, setCustomDateClasses] = useState<
    Record<string, Record<string, 'attend' | 'skip'>>
  >({});
  const [activeCustomDate, setActiveCustomDate] = useState<string | null>(null);

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);

  const customEvents = useMemo<CustomCalendarEvent[]>(() => readCustomEvents(), []);

  const holidayMap = useMemo<Map<string, ManifestCalendarEntry[]>>(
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
    setStepHistory([]);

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
          setStepHistory([]);
          setStep('predict');
        } else {
          setStepHistory([]);
          setStep('verify-sheet');
        }
      } else if (hasSavedClasses) {
        setStepHistory([]);
        setStep('predict');
      } else {
        setStepHistory([]);
        setStep('edit-schedule');
      }
    };

    loadAll();
    return () => {
      cancelled = true;
    };
  }, [activeBatch.hash, sheetCampus, sem, buildInitialMappings]);

  const goToStep = useCallback(
    (next: PredictStep) => {
      setStepHistory((prev) => {
        if (step === 'loading' || step === next) return prev;
        if (prev.length > 0 && prev[prev.length - 1] === next) return prev.slice(0, -1);
        return [...prev, step];
      });
      setStep(next);
    },
    [step]
  );

  const goBackStep = useCallback(() => {
    if (previousStep) {
      setStepHistory((prev) => prev.slice(0, -1));
      setStep(previousStep);
    } else {
      onClose();
    }
  }, [previousStep, onClose]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (activeCustomDate) {
          setActiveCustomDate(null);
        } else if (rangeStart) {
          setRangeStart(null);
          setHoveredDate(null);
        } else if (step !== 'loading' && previousStep) {
          goBackStep();
        } else {
          onClose();
        }
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [activeCustomDate, rangeStart, step, previousStep, goBackStep, onClose]);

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

  const applyRangeAction = useCallback(
    (startKey: string, endKey: string, action: DayAction) => {
      const inRange = getDatesInRange(startKey, endKey);
      if (inRange.length === 0) return;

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
          next[ds] = action;
        }
        return next;
      });
    },
    [getDatesInRange]
  );

  const previewDateSet = useMemo(() => {
    if (!rangeStart || !hoveredDate) return new Set<string>();
    return new Set(getDatesInRange(rangeStart, hoveredDate));
  }, [rangeStart, hoveredDate, getDatesInRange]);

  const openCustomDayModal = useCallback(
    (key: string) => {
      setRangeStart(null);
      setHoveredDate(null);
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
      setHoveredDate(key);
      return;
    }

    applyRangeAction(rangeStart, key, predictAction);
    setRangeStart(null);
    setHoveredDate(null);
  }

  function applyQuickWeek(offsetWeeks: 0 | 1) {
    const start = new Date(today);
    const day = start.getDay();
    const daysFromMon = day === 0 ? 6 : day - 1;
    const monday = new Date(start);
    monday.setDate(start.getDate() - daysFromMon + offsetWeeks * 7);
    const friday = new Date(monday);
    friday.setDate(monday.getDate() + 4);

    const rangeFrom = monday < today ? today : monday;
    if (rangeFrom > friday) return;

    applyRangeAction(formatDateKey(rangeFrom), formatDateKey(friday), predictAction);
    setViewYear(rangeFrom.getFullYear());
    setViewMonth(rangeFrom.getMonth());
    setRangeStart(null);
    setHoveredDate(null);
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
    setStepHistory([]);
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
    setStepHistory([]);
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
    setHoveredDate(null);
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

  const isPreviewing = previewDateSet.size > 0;

  const effectiveDateKeys = useMemo(
    () =>
      Array.from(new Set([...activeDateKeys, ...previewDateSet])),
    [activeDateKeys, previewDateSet]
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

      for (const dateKey of effectiveDateKeys) {
        if (isDateBlocked(dateKey)) continue;
        const weekday = DAY_INDEX_TO_KEY[parseDateKey(dateKey).getDay()];
        if (!weekday) continue;

        if (previewDateSet.has(dateKey)) {
          let count = 0;
          for (const h of item.hashes) {
            count += weeklySchedule[weekday]?.[h] ?? 0;
          }
          if (count > 0) {
            simHeld += count;
            if (predictAction === 'attend') simAttended += count;
          }
          continue;
        }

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
    effectiveDateKeys,
    previewDateSet,
    predictAction,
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

  const unmatchedSlotCount = useMemo(
    () => sheetUniqueSlots.filter((s) => (draftMappings[s] ?? '') === '').length,
    [sheetUniqueSlots, draftMappings]
  );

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

  const thisWeekAvailable = useMemo(() => {
    const day = today.getDay();
    return day >= 1 && day <= 5;
  }, [today]);

  const baseOverallClamped =
    overall.pct !== null ? Math.max(0, Math.min(100, overall.pct)) : 0;
  const projOverallClamped =
    overallProjection.projMetrics.pct !== null
      ? Math.max(0, Math.min(100, overallProjection.projMetrics.pct))
      : 0;
  const overallIsShort = (overallProjection.projMetrics.need ?? 0) > 0;
  const hasAnySim = overallProjection.addedHeld > 0;

  return (
    <motion.div
      className="predict-overlay omen-shell"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      transition={FLUID_SPRING}
    >
      <header
        className={`predict-topbar${isTauri ? ' is-tauri' : ''}${isFullscreen ? ' is-fullscreen' : ''}`}
        data-tauri-drag-region
      >
        <div className="predict-topbar-left">
          <button
            type="button"
            className="predict-back-btn pressable"
            onClick={step !== 'loading' && previousStep ? goBackStep : onClose}
          >
            <ArrowLeft size={14} />
            <span>
              {step !== 'loading' && previousStep
                ? previousStep === 'predict'
                  ? 'Predict'
                  : previousStep === 'edit-schedule'
                    ? 'Schedule'
                    : previousStep === 'verify-sheet'
                      ? 'Mappings'
                      : 'Back to Omen'
                : 'Back to Omen'}
            </span>
          </button>
          <span className="predict-topbar-divider" aria-hidden="true" />
          <span className="predict-topbar-title">Predict</span>
        </div>

        <div className="predict-topbar-right">
          <span className="predict-cutoff-label">{threshold}% target</span>
          <AnimatePresence initial={false}>
            {step === 'predict' && (activeDateKeys.length > 0 || rangeStart) && (
              <motion.button
                key="predict-clear"
                type="button"
                className="predict-reset-btn pressable"
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.92 }}
                transition={TACTILE_SPRING}
                onClick={clearSimulation}
              >
                <RotateCcw size={12} />
                <span>
                  {activeDateKeys.length > 0
                    ? `Clear (${activeDateKeys.length})`
                    : 'Cancel'}
                </span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </header>

      <div className="predict-scroll">
        <div className="predict-container">
          {step === 'loading' && (
            <div className="predict-glass-card predict-loading-card">
              Loading timetable &amp; schedule…
            </div>
          )}

          {step === 'verify-sheet' && sheetPayload && (
            <motion.div
              className="predict-setup-stack"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={TACTILE_SPRING}
            >
              <header className="predict-setup-head">
                <span className="predict-kicker">ONE-TIME SETUP</span>
                <h1 className="predict-setup-title">Match Your Timetable</h1>
                <p className="predict-setup-sub">
                  Check that each Google Sheet slot points to the right enrolled course.
                </p>
              </header>

              {sheetPayload.availableBatches.length > 0 && (
                <div
                  className="predict-glass-card predict-batch-card"
                  onMouseMove={handleCardPointerMove}
                  onMouseLeave={handleCardPointerLeave}
                >
                  <span className="predict-micro-label">YOUR SECTION</span>
                  <div className="predict-batch-pills">
                    {sheetPayload.availableBatches.map((b) => (
                      <button
                        key={b}
                        type="button"
                        aria-pressed={sheetBatch === b}
                        className={`predict-pill-choice pressable${sheetBatch === b ? ' is-active' : ''}`}
                        onClick={() => handleSelectSheetBatch(b)}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {sheetBatch || sheetPayload.availableBatches.length === 0 ? (
                <div
                  className="predict-glass-card predict-setup-card"
                  onMouseMove={handleCardPointerMove}
                  onMouseLeave={handleCardPointerLeave}
                >
                  <div className="predict-mapping-head">
                    <span>SHEET SLOT</span>
                    <span className="predict-mapping-status">
                      {unmatchedSlotCount > 0
                        ? `${unmatchedSlotCount} unmatched`
                        : `${sheetUniqueSlots.length} matched`}
                    </span>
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
                              <span className="predict-unmatched-tag">Select a course</span>
                            )}
                          </div>

                          <div className="predict-select-wrap">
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
                            <ChevronsUpDown
                              size={13}
                              className="predict-select-caret"
                              aria-hidden="true"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="predict-setup-actions">
                    <button
                      type="button"
                      className="predict-ghost-btn pressable"
                      onClick={() => goToStep('edit-schedule')}
                    >
                      Set manually
                    </button>
                    <button
                      type="button"
                      className="predict-primary-btn pressable"
                      onClick={handleConfirmSheetMappings}
                    >
                      <Check size={15} />
                      <span>Confirm &amp; Continue</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="predict-glass-card predict-loading-card">
                  Pick your section above to review slot mappings.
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
              <header className="predict-setup-head">
                <span className="predict-kicker">WEEKLY SCHEDULE</span>
                <h1 className="predict-setup-title">Classes Per Day</h1>
                <p className="predict-setup-sub">
                  Set how many sessions of each subject run from Monday to Saturday.
                </p>
              </header>

              <div
                className="predict-glass-card predict-setup-card"
                onMouseMove={handleCardPointerMove}
                onMouseLeave={handleCardPointerLeave}
              >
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
                        className={`predict-day-tab pressable${isActive ? ' is-active' : ''}`}
                        onClick={() => setEditorDay(day)}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="predict-editor-day-pill"
                            className="predict-day-tab-indicator"
                            transition={TACTILE_SPRING}
                          />
                        )}
                        <span className="predict-day-tab-inner">
                          <span>{WEEKDAY_LABELS[day].short}</span>
                          <span className="predict-day-badge">{count}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="predict-editor-list">
                  {subjects.map((subj) => {
                    const count = weeklySchedule[editorDay]?.[subj.hash] ?? 0;
                    return (
                      <div
                        key={subj.hash}
                        className={`predict-editor-row${count > 0 ? ' is-filled' : ''}`}
                      >
                        <div className="predict-editor-copy">
                          <span className="predict-editor-name">{subj.name}</span>
                          {subj.fullName && subj.fullName !== subj.name && (
                            <span className="predict-muted-sub">{subj.fullName}</span>
                          )}
                        </div>

                        <div
                          className={`predict-stepper-pill${count > 0 ? ' is-active' : ''}`}
                        >
                          <button
                            type="button"
                            className="predict-step-btn pressable"
                            aria-label={`Remove ${subj.name} on ${WEEKDAY_LABELS[editorDay].full}`}
                            disabled={count === 0}
                            onClick={() => adjustEditorSubjectCount(editorDay, subj.hash, -1)}
                          >
                            <Minus size={12} />
                          </button>
                          <span className="predict-step-val">{count}</span>
                          <button
                            type="button"
                            className="predict-step-btn pressable"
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
                  <span className="predict-muted-sub">
                    {totalWeeklyCount} {totalWeeklyCount === 1 ? 'class' : 'classes'} / week
                  </span>
                  <div className="predict-action-cluster">
                    {sheetPayload && (
                      <button
                        type="button"
                        className="predict-ghost-btn pressable"
                        onClick={() => goToStep('verify-sheet')}
                      >
                        Import from sheet
                      </button>
                    )}
                    <button
                      type="button"
                      className="predict-primary-btn pressable"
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
                <section
                  className="predict-glass-card predict-cal-card"
                  onMouseMove={handleCardPointerMove}
                  onMouseLeave={handleCardPointerLeave}
                >
                  <div className="predict-mode-bar">
                    <div
                      className="predict-segmented"
                      role="tablist"
                      aria-label="Selection mode"
                    >
                      {(
                        [
                          { id: 'leave', label: 'Skip Days' },
                          { id: 'attend', label: 'Attend Days' },
                        ] as const
                      ).map((opt) => {
                        const isActive = predictAction === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            className={`predict-seg-btn${isActive ? ` is-active is-${opt.id}` : ''}`}
                            onClick={() => {
                              setPredictAction(opt.id);
                              setRangeStart(null);
                              setHoveredDate(null);
                            }}
                          >
                            {isActive && (
                              <motion.span
                                layoutId="predict-mode-pill"
                                className={`predict-seg-indicator is-${opt.id}`}
                                transition={TACTILE_SPRING}
                              />
                            )}
                            <span className="predict-seg-label">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="predict-nav-group">
                      <button
                        type="button"
                        className="predict-nav-arrow pressable"
                        aria-label="Previous month"
                        onClick={() => stepMonth(-1)}
                      >
                        <ChevronLeft size={15} />
                      </button>
                      <button
                        type="button"
                        className="predict-nav-arrow pressable"
                        aria-label="Jump to today"
                        title="Jump to today"
                        onClick={jumpToToday}
                      >
                        <Crosshair size={13} />
                      </button>
                      <button
                        type="button"
                        className="predict-nav-arrow pressable"
                        aria-label="Next month"
                        onClick={() => stepMonth(1)}
                      >
                        <ChevronRight size={15} />
                      </button>
                    </div>
                  </div>

                  <div className="predict-cal-subhead">
                    <span className="predict-month-label">{monthHeading}</span>
                    <div className="predict-quick-picks">
                      {thisWeekAvailable && (
                        <button
                          type="button"
                          className="predict-quick-chip pressable"
                          onClick={() => applyQuickWeek(0)}
                        >
                          This week
                        </button>
                      )}
                      <button
                        type="button"
                        className="predict-quick-chip pressable"
                        onClick={() => applyQuickWeek(1)}
                      >
                        Next week
                      </button>
                    </div>
                  </div>

                  <p className={`predict-hint-bar${rangeStart ? ' is-selecting' : ''}`}>
                    {rangeStart ? (
                      <>
                        <span>
                          From <strong>{formatShortDay(rangeStart)}</strong> — pick an end date
                        </span>
                        <button
                          type="button"
                          className="predict-inline-cancel"
                          onClick={() => {
                            setRangeStart(null);
                            setHoveredDate(null);
                          }}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <span>
                        Click a start &amp; end date · Right-click or hold a day for specific classes
                      </span>
                    )}
                  </p>

                  <div className="predict-weekdays" aria-hidden="true">
                    {WEEKDAY_HEADERS.map((d, idx) => (
                      <span
                        key={idx}
                        className={`predict-weekday${idx >= 5 ? ' is-weekend' : ''}`}
                      >
                        {d}
                      </span>
                    ))}
                  </div>

                  <div
                    className="predict-cal-grid"
                    onMouseLeave={() => setHoveredDate(null)}
                  >
                    {calendarCells.map((cell) => {
                      const isPast = cell.date < today;
                      const holidayName = isHolidayDate(cell.key);
                      const suspendedEv = getSuspendedCustomEvent(cell.key);
                      const blocked =
                        !cell.inMonth ||
                        isPast ||
                        cell.isWeekend ||
                        Boolean(holidayName || suspendedEv);
                      const isToday = cell.key === todayKey;
                      const isAnchor = rangeStart === cell.key;
                      const isPreview = !blocked && !isAnchor && previewDateSet.has(cell.key);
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
                        isAnchor ? `is-anchor is-${predictAction}` : '',
                        isPreview ? `is-preview is-${predictAction}` : '',
                        !hasCustom && dayAction === 'leave' ? 'is-skip' : '',
                        !hasCustom && dayAction === 'attend' ? 'is-attend' : '',
                        hasCustom ? 'is-custom-day' : '',
                      ]
                        .filter(Boolean)
                        .join(' ');

                      const periodCount = !blocked
                        ? getScheduledPeriodsForDate(cell.key).length
                        : 0;
                      const tooltip =
                        holidayName ||
                        suspendedEv?.title ||
                        (!blocked && periodCount > 0
                          ? `${periodCount} ${periodCount === 1 ? 'class' : 'classes'}`
                          : undefined);

                      return (
                        <button
                          key={cell.key}
                          type="button"
                          disabled={blocked}
                          title={tooltip}
                          className={classes}
                          onMouseEnter={() => {
                            if (rangeStart && !blocked) setHoveredDate(cell.key);
                          }}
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
                            <span className="predict-custom-dots" aria-hidden="true">
                              {customAttend > 0 && <span className="predict-dot is-attend" />}
                              {customSkip > 0 && <span className="predict-dot is-skip" />}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="predict-legend">
                    <span className="predict-legend-item is-skip">Skip</span>
                    <span className="predict-legend-item is-attend">Attend</span>
                    <span className="predict-legend-item is-holiday">Off / Holiday</span>
                    <span className="predict-legend-item is-custom">Custom day</span>
                  </div>
                </section>
              </div>

              <div className="predict-right-col">
                <section
                  className="predict-glass-card predict-overall-card"
                  onMouseMove={handleCardPointerMove}
                  onMouseLeave={handleCardPointerLeave}
                >
                  <div className="predict-overall-top">
                    <div className="predict-overall-copy">
                      <div className="predict-overall-label-row">
                        <span className="predict-micro-label">OVERALL FORECAST</span>
                        {isPreviewing && (
                          <span
                            className={`predict-preview-badge is-${predictAction}`}
                          >
                            Live preview
                          </span>
                        )}
                      </div>
                      <div className="predict-overall-trajectory">
                        <span className="predict-overall-from">{overall.pctDisplay}</span>
                        {hasAnySim && (
                          <>
                            <ArrowRight size={14} className="predict-arrow" />
                            <span
                              className={`predict-overall-to${overallIsShort ? ' is-need' : ' is-merit'}`}
                            >
                              {overallProjection.projMetrics.pctDisplay}
                            </span>
                            {Math.abs(overallProjection.delta) >= 0.05 && (
                              <span
                                className={`predict-delta-pill${
                                  overallProjection.delta >= 0 ? ' is-up' : ' is-down'
                                }`}
                              >
                                {overallProjection.delta >= 0 ? '+' : ''}
                                {overallProjection.delta.toFixed(1)}%
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="predict-overall-meta">
                      <span className="predict-overall-record">
                        {overallProjection.projMetrics.record}
                      </span>
                      {hasAnySim && (
                        <span className="predict-muted-sub">
                          {overallProjection.addedAttended > 0 &&
                            `+${overallProjection.addedAttended} attend`}
                          {overallProjection.addedAttended > 0 &&
                            overallProjection.addedSkipped > 0 &&
                            ' · '}
                          {overallProjection.addedSkipped > 0 &&
                            `−${overallProjection.addedSkipped} skip`}
                        </span>
                      )}
                    </div>
                  </div>

                  {overall.totalHeld > 0 && (
                    <div className="predict-rail-wrap" aria-hidden="true">
                      <div className="predict-rail-track">
                        <motion.div
                          className={`predict-rail-fill${overallIsShort ? ' is-need' : ''}`}
                          initial={false}
                          animate={{ width: `${projOverallClamped}%` }}
                          transition={FLUID_SPRING}
                        />
                        {hasAnySim && (
                          <span
                            className="predict-rail-origin"
                            style={{ left: `${baseOverallClamped}%` }}
                          />
                        )}
                        <span
                          className="predict-rail-cutoff"
                          style={{ left: `${threshold}%` }}
                        />
                      </div>
                    </div>
                  )}
                </section>

                <section
                  className="predict-glass-card predict-impact-card"
                  onMouseMove={handleCardPointerMove}
                  onMouseLeave={handleCardPointerLeave}
                >
                  <div className="predict-impact-head">
                    <span className="predict-micro-label">SUBJECTS</span>
                    <span className="predict-muted-sub">
                      {isPreviewing
                        ? `Previewing ${effectiveDateKeys.length} ${effectiveDateKeys.length === 1 ? 'day' : 'days'}`
                        : activeDateKeys.length > 0
                          ? `${activeDateKeys.length} ${activeDateKeys.length === 1 ? 'day' : 'days'} selected`
                          : 'Select dates to preview'}
                    </span>
                  </div>

                  <div className="predict-impact-list">
                    {subjectProjections.map(
                      ({
                        item,
                        simAttended,
                        simSkipped,
                        simHeld,
                        baseMetrics,
                        projMetrics,
                        delta,
                      }) => {
                        const isShort = (projMetrics.need ?? 0) > 0;
                        const isEmpty = projMetrics.pct === null;
                        const basePct =
                          baseMetrics.pct !== null
                            ? Math.max(0, Math.min(100, baseMetrics.pct))
                            : 0;
                        const projPct =
                          projMetrics.pct !== null
                            ? Math.max(0, Math.min(100, projMetrics.pct))
                            : 0;
                        const isQuiet = hasAnySim && simHeld === 0;

                        return (
                          <div
                            key={item.id}
                            className={`predict-impact-row${simHeld > 0 ? ' is-changed' : ''}${isQuiet ? ' is-quiet' : ''}`}
                          >
                            <div className="predict-impact-top">
                              <div className="predict-impact-left">
                                <span className="predict-impact-name">{item.name}</span>
                                <div className="predict-impact-records">
                                  <span>{baseMetrics.record}</span>
                                  {simHeld > 0 && (
                                    <>
                                      <ArrowRight size={10} />
                                      <strong>{projMetrics.record}</strong>
                                      {simAttended > 0 && (
                                        <span className="predict-chip is-attend">
                                          +{simAttended}
                                        </span>
                                      )}
                                      {simSkipped > 0 && (
                                        <span className="predict-chip is-skip">
                                          −{simSkipped}
                                        </span>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="predict-impact-right">
                                <div className="predict-impact-pct-row">
                                  {simHeld > 0 && Math.abs(delta) >= 0.05 && (
                                    <span
                                      className={`predict-delta-pill is-compact${
                                        delta >= 0 ? ' is-up' : ' is-down'
                                      }`}
                                    >
                                      {delta >= 0 ? '+' : ''}
                                      {delta.toFixed(1)}%
                                    </span>
                                  )}
                                  <span
                                    className={`predict-impact-pct${
                                      isEmpty ? '' : isShort ? ' is-need' : ' is-merit'
                                    }`}
                                  >
                                    {projMetrics.pctDisplay}
                                  </span>
                                </div>

                                {isEmpty ? (
                                  <span className="predict-standing is-neutral">—</span>
                                ) : isShort ? (
                                  <span className="predict-standing is-need">
                                    Required · {projMetrics.needDisplay}
                                  </span>
                                ) : (
                                  <span className="predict-standing is-merit">
                                    Buffer · {projMetrics.skipDisplay}
                                  </span>
                                )}
                              </div>
                            </div>

                            {!isEmpty && (
                              <div className="predict-mini-rail" aria-hidden="true">
                                <motion.div
                                  className={`predict-rail-fill${isShort ? ' is-need' : ''}`}
                                  initial={false}
                                  animate={{ width: `${projPct}%` }}
                                  transition={FLUID_SPRING}
                                />
                                {simHeld > 0 && (
                                  <span
                                    className="predict-rail-origin"
                                    style={{ left: `${basePct}%` }}
                                  />
                                )}
                                <span
                                  className="predict-rail-cutoff"
                                  style={{ left: `${threshold}%` }}
                                />
                              </div>
                            )}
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
                className="predict-ghost-btn pressable"
                onClick={() => goToStep('edit-schedule')}
              >
                <SlidersHorizontal size={13} />
                <span>Edit Schedule ({totalWeeklyCount}/wk)</span>
              </button>

              {sheetPayload && (
                <button
                  type="button"
                  className="predict-ghost-btn pressable"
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
                    goToStep('verify-sheet');
                  }}
                >
                  <CalendarIcon size={13} />
                  <span>Sheet Mappings</span>
                </button>
              )}
            </footer>
          )}
        </div>
      </div>

      <AnimatePresence>
        {activeCustomDate && (
          <motion.div
            className="predict-modal-backdrop"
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
              className="predict-modal"
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.97 }}
              transition={TACTILE_SPRING}
            >
              <div className="predict-modal-head">
                <div>
                  <h3 className="predict-modal-title">
                    {formatReadableDate(activeCustomDate)}
                  </h3>
                  <p className="predict-muted-sub">
                    {activeDayPeriods.length}{' '}
                    {activeDayPeriods.length === 1 ? 'class' : 'classes'} scheduled
                  </p>
                </div>
                <div className="predict-modal-head-actions">
                  <button
                    type="button"
                    className="predict-modal-back-btn pressable"
                    onClick={() => setActiveCustomDate(null)}
                  >
                    <ArrowLeft size={12} />
                    <span>Back</span>
                  </button>
                  <button
                    type="button"
                    className="predict-close-btn pressable"
                    aria-label="Close day customizer"
                    onClick={() => setActiveCustomDate(null)}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              {activeDayPeriods.length > 1 && (
                <div className="predict-bulk-row">
                  <button
                    type="button"
                    className="predict-link-btn"
                    onClick={() => {
                      const next: Record<string, 'attend' | 'skip'> = {};
                      for (const p of activeDayPeriods) next[p.classId] = 'attend';
                      setCustomDateClasses((prev) => ({
                        ...prev,
                        [activeCustomDate]: next,
                      }));
                    }}
                  >
                    Attend all
                  </button>
                  <button
                    type="button"
                    className="predict-link-btn is-skip"
                    onClick={() => {
                      const next: Record<string, 'attend' | 'skip'> = {};
                      for (const p of activeDayPeriods) next[p.classId] = 'skip';
                      setCustomDateClasses((prev) => ({
                        ...prev,
                        [activeCustomDate]: next,
                      }));
                    }}
                  >
                    Skip all
                  </button>
                </div>
              )}

              <div className="predict-custom-list">
                {activeDayPeriods.length === 0 ? (
                  <p className="predict-muted-sub" style={{ textAlign: 'center', padding: '1rem 0' }}>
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
                            className={`predict-mini-btn pressable${status === 'attend' ? ' is-attend' : ''}`}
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
                            className={`predict-mini-btn pressable${status === 'skip' ? ' is-skip' : ''}`}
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
                  className="predict-link-btn"
                  onClick={() => {
                    setCustomDateClasses((prev) => {
                      const next = { ...prev };
                      delete next[activeCustomDate];
                      return next;
                    });
                    setActiveCustomDate(null);
                  }}
                >
                  Reset day
                </button>
                <button
                  type="button"
                  className="predict-primary-btn pressable"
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
