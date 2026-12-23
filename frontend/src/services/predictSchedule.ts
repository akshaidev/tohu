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
