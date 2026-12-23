import {
  Atom,
  BookOpen,
  Brain,
  Code2,
  Cpu,
  FlaskConical,
  Globe,
  HeartPulse,
  Layers,
  PenTool,
  Sigma,
  Terminal,
  type LucideIcon,
} from 'lucide-react';

export type SubjectIconKey =
  | 'book'
  | 'lab'
  | 'wellness'
  | 'code'
  | 'cpu'
  | 'sigma'
  | 'atom'
  | 'brain'
  | 'globe'
  | 'pen'
  | 'terminal'
  | 'layers';

export interface SubjectIconOption {
  key: SubjectIconKey;
  label: string;
  Icon: LucideIcon;
}

export const SUBJECT_ICON_OPTIONS: SubjectIconOption[] = [
  { key: 'book', label: 'Theory', Icon: BookOpen },
  { key: 'lab', label: 'Lab', Icon: FlaskConical },
  { key: 'wellness', label: 'Wellness', Icon: HeartPulse },
  { key: 'code', label: 'Code', Icon: Code2 },
  { key: 'cpu', label: 'Hardware', Icon: Cpu },
  { key: 'sigma', label: 'Maths', Icon: Sigma },
  { key: 'atom', label: 'Science', Icon: Atom },
  { key: 'brain', label: 'AI', Icon: Brain },
  { key: 'globe', label: 'Language', Icon: Globe },
  { key: 'pen', label: 'Design', Icon: PenTool },
  { key: 'terminal', label: 'Systems', Icon: Terminal },
  { key: 'layers', label: 'Combined', Icon: Layers },
];

const ICON_MAP: Record<SubjectIconKey, LucideIcon> = Object.fromEntries(
  SUBJECT_ICON_OPTIONS.map((option) => [option.key, option.Icon])
) as Record<SubjectIconKey, LucideIcon>;

export function getSubjectIconComponent(key: SubjectIconKey): LucideIcon {
  return ICON_MAP[key] ?? BookOpen;
}

export function getDefaultSubjectIconKey(
  name: string,
  isCombined: boolean
): SubjectIconKey {
  if (isCombined) return 'layers';
  if (/\b(lab|practical|workshop)\b/i.test(name)) return 'lab';
  if (/\b(yoga|wellness|health|fitness|sports?|pe)\b/i.test(name)) return 'wellness';
  return 'book';
}

function storageKey(batchHash: string): string {
  return `tohu_subject_icons_${batchHash}`;
}

export function readSubjectIcons(
  batchHash: string
): Record<string, SubjectIconKey> {
  try {
    const raw = localStorage.getItem(storageKey(batchHash));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const next: Record<string, SubjectIconKey> = {};
    for (const [id, val] of Object.entries(parsed)) {
      if (typeof val === 'string' && val in ICON_MAP) {
        next[id] = val as SubjectIconKey;
      }
    }
    return next;
  } catch {
    return {};
  }
}

export function saveSubjectIcons(
  batchHash: string,
  icons: Record<string, SubjectIconKey>
): void {
  try {
    localStorage.setItem(storageKey(batchHash), JSON.stringify(icons));
  } catch {}
}
