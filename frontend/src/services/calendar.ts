import { normalizeSemester } from './semester';

export type EventCategory = 'Personal' | 'IA' | 'Mid-Sem' | 'End-Sem' | 'Holiday';

export interface CustomCalendarEvent {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  category: EventCategory;
  hasClasses: boolean;
}

export interface ManifestHolidayRange {
  id?: string;
  title?: string;
  name?: string;
  startDate: string;
  endDate?: string;
  sem?: string | number | null;
  suspendClasses?: boolean;
}

export interface ManifestCalendarEntry {
  title: string;
  isHoliday: boolean;
}

const CUSTOM_EVENTS_KEY = 'tohu_custom_calendar_events';
const MANIFEST_CACHE_KEY = 'tohu_app_manifest';

export function detectManifestCampus(batchTitle: string): string | null {
  const lower = batchTitle.toLowerCase();
  if (lower.includes('svyasa') || lower.includes('s-vyasa') || lower.includes('vyasa')) {
    return 's-vyasa';
  }
  if (lower.includes('adypu') || lower.includes('pune')) {
    return 'adypu';
  }
  if (lower.includes('smru') || lower.includes('st. mary') || lower.includes('st mary')) {
    return 'st-marys';
  }
  if (lower.includes('rishihood') || lower.includes('sonipat') || /\bru\b/.test(lower)) {
    return 'rishihood';
  }
  return null;
}

export function formatDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function readCachedManifest(): Record<string, unknown> | null {
  try {
    const raw = localStorage.getItem(MANIFEST_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function saveCachedManifest(manifest: Record<string, unknown>): void {
  try {
    localStorage.setItem(MANIFEST_CACHE_KEY, JSON.stringify(manifest));
  } catch {}
}

export function buildHolidayMap(
  manifest: Record<string, unknown> | null,
  campus: string | null,
  sem?: string | null
): Map<string, ManifestCalendarEntry[]> {
  const map = new Map<string, ManifestCalendarEntry[]>();
  if (!manifest || !campus) return map;

  const holidaysRoot = manifest.holidays as Record<string, ManifestHolidayRange[]> | undefined;
  const list = holidaysRoot?.[campus] ?? (campus === 'st-marys' ? holidaysRoot?.smru : undefined);
  if (!Array.isArray(list)) return map;

  const targetSem = normalizeSemester(sem);

  for (const item of list) {
    if (!item?.startDate) continue;

    const itemSem = normalizeSemester(item.sem);
    if (itemSem !== 'all' && targetSem !== 'all' && itemSem !== targetSem) {
      continue;
    }

    const title = (item.title || item.name || 'Holiday').trim();
    const isHoliday = item.suspendClasses !== false;
    const start = new Date(`${item.startDate}T00:00:00`);
    const end = new Date(`${(item.endDate || item.startDate)}T00:00:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;

    const cursor = new Date(start);
    while (cursor <= end) {
      const key = formatDateKey(cursor);
      const existing = map.get(key) ?? [];
      existing.push({ title, isHoliday });
      map.set(key, existing);
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return map;
}

export function readCustomEvents(): CustomCalendarEvent[] {
  try {
    const raw = localStorage.getItem(CUSTOM_EVENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomEvents(events: CustomCalendarEvent[]): void {
  try {
    localStorage.setItem(CUSTOM_EVENTS_KEY, JSON.stringify(events));
  } catch {}
}

export function isDateInEvent(dateKey: string, event: CustomCalendarEvent): boolean {
  return dateKey >= event.startDate && dateKey <= (event.endDate || event.startDate);
}
