export type Threshold = 65 | 75;

export interface SubjectMetrics {
  record: string;
  pct: number | null;
  pctDisplay: string;
  need: number | null;
  needDisplay: string;
  skip: number | null;
  skipDisplay: string;
}

export interface OverallMetrics extends SubjectMetrics {
  totalAttended: number;
  totalHeld: number;
}

const THRESHOLD_KEY = 'tohu_attendance_threshold';

export function readAttendanceThreshold(): Threshold {
  try {
    const raw = localStorage.getItem(THRESHOLD_KEY);
    return raw === '65' ? 65 : 75;
  } catch {
    return 75;
  }
}

export function saveAttendanceThreshold(threshold: Threshold): void {
  try {
    localStorage.setItem(THRESHOLD_KEY, String(threshold));
  } catch {}
}

export function computeMetrics(
  attended: number,
  held: number,
  threshold: Threshold = 75
): SubjectMetrics {
  const record = `${attended} / ${held}`;

  if (held === 0) {
    return {
      record: '0 / 0',
      pct: null,
      pctDisplay: '—',
      need: null,
      needDisplay: '—',
      skip: null,
      skipDisplay: '—',
    };
  }

  const pct = (attended / held) * 100;
  const target = threshold * held;

  if (100 * attended >= target) {
    const skip = Math.max(0, Math.floor((100 * attended - target) / threshold));
    return {
      record,
      pct,
      pctDisplay: `${pct.toFixed(1)}%`,
      need: 0,
      needDisplay: '0',
      skip,
      skipDisplay: String(skip),
    };
  }

  const need = Math.max(0, Math.ceil((target - 100 * attended) / (100 - threshold)));
  return {
    record,
    pct,
    pctDisplay: `${pct.toFixed(1)}%`,
    need,
    needDisplay: String(need),
    skip: 0,
    skipDisplay: '0',
  };
}

export function computeOverall(
  subjects: { attended: number; held: number }[],
  threshold: Threshold = 75
): OverallMetrics {
  const totalAttended = subjects.reduce((s, x) => s + x.attended, 0);
  const totalHeld = subjects.reduce((s, x) => s + x.held, 0);
  const m = computeMetrics(totalAttended, totalHeld, threshold);

  return {
    totalAttended,
    totalHeld,
    ...m,
  };
}
