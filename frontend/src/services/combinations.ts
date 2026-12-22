import type { SubjectStub } from './semester';

export interface SubjectCombination {
  id: string;
  name: string;
  subjectHashes: string[];
}

export interface DisplaySubjectItem {
  id: string;
  name: string;
  fullName: string;
  hashes: string[];
  isCombined: boolean;
}

const STORAGE_PREFIX = 'tohu_subject_combinations_';

export function readCombinations(batchHash: string): SubjectCombination[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${batchHash}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCombinations(
  batchHash: string,
  combinations: SubjectCombination[]
): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${batchHash}`, JSON.stringify(combinations));
  } catch {}
}

export function buildDisplaySubjects(
  subjects: SubjectStub[],
  combinations: SubjectCombination[]
): DisplaySubjectItem[] {
  const byHash = new Map(subjects.map((s) => [s.hash, s]));
  const claimed = new Set<string>();
  const combinedItems: DisplaySubjectItem[] = [];

  for (const combo of combinations) {
    const validMembers = combo.subjectHashes
      .map((h) => byHash.get(h))
      .filter((s): s is SubjectStub => Boolean(s) && !claimed.has(s!.hash));

    if (validMembers.length < 2) continue;

    for (const m of validMembers) {
      claimed.add(m.hash);
    }

    combinedItems.push({
      id: combo.id,
      name: combo.name,
      fullName: validMembers.map((m) => m.name).join(' + '),
      hashes: validMembers.map((m) => m.hash),
      isCombined: true,
    });
  }

  const standaloneItems: DisplaySubjectItem[] = subjects
    .filter((s) => !claimed.has(s.hash))
    .map((s) => ({
      id: s.hash,
      name: s.name,
      fullName: s.fullName,
      hashes: [s.hash],
      isCombined: false,
    }));

  return [...combinedItems, ...standaloneItems];
}
