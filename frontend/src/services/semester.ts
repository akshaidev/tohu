export interface SubjectStub {
  hash: string;
  name: string;
  fullName: string;
}

export interface DegreeBatch {
  hash: string;
  label: string;
  fullLabel: string;
  isActive: boolean;
  isOngoing: boolean;
  subjects: SubjectStub[];
}

const SELECTED_BATCH_KEY = 'tohu_selected_batch_hash';

export function getSelectedBatchHash(): string | null {
  try {
    return localStorage.getItem(SELECTED_BATCH_KEY);
  } catch {
    return null;
  }
}

export function setSelectedBatchHash(hash: string): void {
  try {
    localStorage.setItem(SELECTED_BATCH_KEY, hash);
  } catch {}
}

export function clearSelectedBatchHash(): void {
  try {
    localStorage.removeItem(SELECTED_BATCH_KEY);
  } catch {}
}

export function getActiveBatch(batches: DegreeBatch[]): DegreeBatch | null {
  if (!batches || batches.length === 0) return null;

  const ongoing = batches.find(
    (b) =>
      b.isOngoing === true ||
      b.isActive === true ||
      b.label?.toLowerCase().includes('ongoing') ||
      b.fullLabel?.toLowerCase().includes('ongoing')
  );
  if (ongoing) return ongoing;

  const semesterSorted = [...batches].sort((a, b) => {
    const semA = parseInt((a.label || a.fullLabel)?.match(/S(\d+)/i)?.[1] || '0', 10);
    const semB = parseInt((b.label || b.fullLabel)?.match(/S(\d+)/i)?.[1] || '0', 10);
    return semB - semA;
  });

  return semesterSorted[0] || batches[0];
}

export function detectSemester(batchStr: string): string {
  if (!batchStr) return '1';
  const m =
    batchStr.match(/\bS(?:em(?:ester)?)?[\s\-_]*([1-8])\b/i) ||
    batchStr.match(/\b([1-8])(?:st|nd|rd|th)?[\s\-_]*sem(?:ester)?\b/i);
  return m ? m[1] : '1';
}

export function normalizeSemester(sem?: string | number | null): string {
  if (sem === undefined || sem === null) {
    return 'all';
  }

  const str = String(sem).trim().toLowerCase();
  if (!str || str === 'all') {
    return 'all';
  }

  const match =
    str.match(/^(?:s(?:em(?:ester)?)?[\s\-_]*)?(\d+)$/i) ||
    str.match(/\b(?:s(?:em(?:ester)?)?[\s\-_]*|semester\s*)([1-8])\b/i) ||
    str.match(/\b([1-8])(?:st|nd|rd|th)?[\s\-_]*sem(?:ester)?\b/i);
  if (match) {
    return match[1];
  }

  return str;
}
