export type PortalTab = 'home' | 'academics' | 'activity' | 'void';

export type HomeMetricSectionId = 'lectures' | 'assignments' | 'contests' | 'quizzes';

export type HomeSectionId = HomeMetricSectionId | 'live';

export type ActivitySectionId =
  | 'quests'
  | 'scorecard'
  | 'calendar'
  | 'support'
  | 'leaderboard';

export type QuestSubTab = 'assignments' | 'quiz' | 'contests';

export interface PerformanceMetric {
  id: HomeMetricSectionId;
  label: string;
  completed: number;
  total: number;
  percentage: number;
  unitLabel: string;
}

export type ClassStatus = 'Live' | 'Upcoming' | 'Scheduled';

export interface TimetableClassItem {
  id: string;
  kind: 'class';
  subject: string;
  subtitle: string;
  teacher: string;
  startTime: string;
  endTime: string;
  location: string;
  roomDetail: string;
  batches: string[];
  status: ClassStatus;
  joinUrl: string;
}

export interface TimetableBreakItem {
  id: string;
  kind: 'break';
  label: string;
  startTime: string;
  endTime: string;
}

export type TimetableEntry = TimetableClassItem | TimetableBreakItem;

export interface PortalCalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time?: string;
  note?: string;
  kind: 'holiday' | 'custom';
}

import type { DegreeBatch } from '../services/semester';

export interface PortalSubject {
  id: string;
  name: string;
  category: 'Theory' | 'Lab' | 'Wellness';
  code: string;
}

export function classifySubjectCategory(name: string): PortalSubject['category'] {
  const lower = name.toLowerCase();
  if (lower.includes('lab')) return 'Lab';
  if (lower.includes('yoga') || lower.includes('wellness')) return 'Wellness';
  return 'Theory';
}

export function resolveSubjectsForBatch(activeBatch: DegreeBatch | null): PortalSubject[] {
  if (activeBatch && activeBatch.subjects && activeBatch.subjects.length > 0) {
    return activeBatch.subjects.map((sub, idx) => ({
      id: sub.hash || `sub-${idx}`,
      name: sub.name || sub.fullName,
      category: classifySubjectCategory(sub.name || sub.fullName),
      code: `SUB-${String(idx + 1).padStart(2, '0')}`,
    }));
  }
  return DEFAULT_SUBJECTS;
}

export interface LectureBreakdownRow {
  id: string;
  subject: string;
  code: string;
  instructor: string;
  attended: number;
  total: number;
  lastSession: string;
}

export interface AssignmentRow {
  id: string;
  title: string;
  subject: string;
  dueDate: string;
  status: 'Completed' | 'Pending' | 'Late';
  score: string;
}

export interface ContestRow {
  id: string;
  title: string;
  subject: string;
  date: string;
  status: 'Attempted' | 'Missed';
  score: string;
  rank: string;
}

export interface QuizRow {
  id: string;
  title: string;
  subject: string;
  date: string;
  status: 'Attempted' | 'Missed';
  score: string;
}

export const DEFAULT_INSTITUTION_LABEL =
  "Newton School of Technology'26 (CS) (SVYASA) – S1 B'26-CS A";

export const DEFAULT_BATCH_LABEL = "S1 B'26-CS A";

export const PERFORMANCE_METRICS: Record<HomeMetricSectionId, PerformanceMetric> = {
  lectures: {
    id: 'lectures',
    label: 'Lectures',
    completed: 132,
    total: 239,
    percentage: 55,
    unitLabel: 'attended',
  },
  assignments: {
    id: 'assignments',
    label: 'My Assignments',
    completed: 187,
    total: 222,
    percentage: 84,
    unitLabel: 'completed',
  },
  contests: {
    id: 'contests',
    label: 'Contests',
    completed: 31,
    total: 37,
    percentage: 83,
    unitLabel: 'attempted',
  },
  quizzes: {
    id: 'quizzes',
    label: 'Quizzes',
    completed: 3,
    total: 33,
    percentage: 9,
    unitLabel: 'attempted',
  },
};

export const TIMETABLE_BATCH_FILTERS = ['ALL BATCHES', 'BATCH A1', 'BATCH A2'] as const;

export type TimetableBatchFilter = (typeof TIMETABLE_BATCH_FILTERS)[number];

/**
 * Weekly schedule keyed by JS weekday index: 1 = Monday ... 6 = Saturday.
 * Combines timetable metadata with instructor, room detail, and join link.
 */
export const WEEKLY_TIMETABLE: Record<number, TimetableEntry[]> = {
  1: [
    {
      id: 'mon-1',
      kind: 'class',
      subject: 'AP-ROBO LEC',
      subtitle: 'applied physics & robotics',
      teacher: 'Dr. Vikram Nair',
      startTime: '09:00',
      endTime: '10:30',
      location: 'CLASSROOM 6',
      roomDetail: 'Block B · 2nd Floor',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/ap-robo-lec',
    },
    {
      id: 'mon-2',
      kind: 'class',
      subject: 'ENGLISH LEC',
      subtitle: 'communication & writing',
      teacher: 'Prof. Meera Iyer',
      startTime: '10:45',
      endTime: '12:00',
      location: 'CLASSROOM 8',
      roomDetail: 'Block A · 3rd Floor',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/english-lec',
    },
    {
      id: 'mon-break',
      kind: 'break',
      label: 'RECESS / BREAK — LUNCH',
      startTime: '12:00',
      endTime: '13:30',
    },
    {
      id: 'mon-3',
      kind: 'class',
      subject: 'SNAI LAB',
      subtitle: 'practical lab',
      teacher: 'Rohan Deshmukh & TFs',
      startTime: '13:30',
      endTime: '15:30',
      location: 'AI LAB 2',
      roomDetail: 'Innovation Wing · Ground Floor',
      batches: ['BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/snai-lab-a2',
    },
    {
      id: 'mon-4',
      kind: 'class',
      subject: 'M1 LAB',
      subtitle: 'practical lab',
      teacher: 'Prof. Arjun Mehta',
      startTime: '13:30',
      endTime: '15:30',
      location: 'MATH STUDIO 1',
      roomDetail: 'Block A · 1st Floor',
      batches: ['BATCH A1'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/m1-lab-a1',
    },
    {
      id: 'mon-5',
      kind: 'class',
      subject: 'YOGA',
      subtitle: 'wellness & mindfulness',
      teacher: 'Acharya Siddharth Rao',
      startTime: '16:00',
      endTime: '17:00',
      location: 'WELLNESS HALL',
      roomDetail: 'SVYASA Courtyard Pavilion',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/yoga-a2',
    },
  ],
  2: [
    {
      id: 'tue-1',
      kind: 'class',
      subject: 'PSP LEC',
      subtitle: 'computer science',
      teacher: 'Dr. Kavita Rao',
      startTime: '09:00',
      endTime: '10:30',
      location: 'CLASSROOM 8',
      roomDetail: 'Block A · 3rd Floor · Hybrid',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Live',
      joinUrl: 'https://my.newtonschool.co/live/psp-lec',
    },
    {
      id: 'tue-2',
      kind: 'class',
      subject: 'M1 LEC',
      subtitle: 'theory lecture',
      teacher: 'Prof. Arjun Mehta',
      startTime: '10:45',
      endTime: '12:00',
      location: 'CLASSROOM 8',
      roomDetail: 'Block A · 3rd Floor · Hybrid',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Upcoming',
      joinUrl: 'https://my.newtonschool.co/live/m1-lec',
    },
    {
      id: 'tue-break',
      kind: 'break',
      label: 'RECESS / BREAK — LUNCH',
      startTime: '12:00',
      endTime: '13:30',
    },
    {
      id: 'tue-3',
      kind: 'class',
      subject: 'PSP LAB',
      subtitle: 'practical lab',
      teacher: 'Ananya Kulkarni & TFs',
      startTime: '13:30',
      endTime: '15:30',
      location: 'CS LAB 3',
      roomDetail: 'Tech Block · 2nd Floor',
      batches: ['BATCH A2'],
      status: 'Upcoming',
      joinUrl: 'https://my.newtonschool.co/live/psp-lab-a2',
    },
    {
      id: 'tue-4',
      kind: 'class',
      subject: 'AP-ROBO LAB',
      subtitle: 'practical lab',
      teacher: 'Dr. Vikram Nair & TFs',
      startTime: '13:30',
      endTime: '15:30',
      location: 'ROBOTICS LAB 1',
      roomDetail: 'Maker Wing · 1st Floor',
      batches: ['BATCH A1'],
      status: 'Upcoming',
      joinUrl: 'https://my.newtonschool.co/live/ap-robo-lab-a1',
    },
    {
      id: 'tue-5',
      kind: 'class',
      subject: 'SNAI LEC',
      subtitle: 'theory lecture',
      teacher: 'Rohan Deshmukh',
      startTime: '15:45',
      endTime: '17:00',
      location: 'CLASSROOM 5',
      roomDetail: 'Block B · 1st Floor · Hybrid',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/snai-lec',
    },
  ],
  3: [
    {
      id: 'wed-1',
      kind: 'class',
      subject: 'M1 LEC',
      subtitle: 'theory lecture',
      teacher: 'Prof. Arjun Mehta',
      startTime: '09:00',
      endTime: '10:30',
      location: 'CLASSROOM 8',
      roomDetail: 'Block A · 3rd Floor · Hybrid',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/m1-lec',
    },
    {
      id: 'wed-2',
      kind: 'class',
      subject: 'PSP LEC',
      subtitle: 'computer science',
      teacher: 'Dr. Kavita Rao',
      startTime: '10:45',
      endTime: '12:00',
      location: 'CLASSROOM 8',
      roomDetail: 'Block A · 3rd Floor · Hybrid',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/psp-lec',
    },
    {
      id: 'wed-break',
      kind: 'break',
      label: 'RECESS / BREAK — LUNCH',
      startTime: '12:00',
      endTime: '13:30',
    },
    {
      id: 'wed-3',
      kind: 'class',
      subject: 'AP-ROBO LAB',
      subtitle: 'practical lab',
      teacher: 'Dr. Vikram Nair & TFs',
      startTime: '13:30',
      endTime: '15:30',
      location: 'ROBOTICS LAB 1',
      roomDetail: 'Maker Wing · 1st Floor',
      batches: ['BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/ap-robo-lab-a2',
    },
    {
      id: 'wed-4',
      kind: 'class',
      subject: 'PSP LAB',
      subtitle: 'practical lab',
      teacher: 'Ananya Kulkarni & TFs',
      startTime: '13:30',
      endTime: '15:30',
      location: 'CS LAB 3',
      roomDetail: 'Tech Block · 2nd Floor',
      batches: ['BATCH A1'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/psp-lab-a1',
    },
  ],
  4: [
    {
      id: 'thu-1',
      kind: 'class',
      subject: 'SNAI LEC',
      subtitle: 'theory lecture',
      teacher: 'Rohan Deshmukh',
      startTime: '09:00',
      endTime: '10:30',
      location: 'CLASSROOM 5',
      roomDetail: 'Block B · 1st Floor · Hybrid',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/snai-lec',
    },
    {
      id: 'thu-2',
      kind: 'class',
      subject: 'AP-ROBO LEC',
      subtitle: 'applied physics & robotics',
      teacher: 'Dr. Vikram Nair',
      startTime: '10:45',
      endTime: '12:00',
      location: 'CLASSROOM 6',
      roomDetail: 'Block B · 2nd Floor',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/ap-robo-lec',
    },
    {
      id: 'thu-break',
      kind: 'break',
      label: 'RECESS / BREAK — LUNCH',
      startTime: '12:00',
      endTime: '13:30',
    },
    {
      id: 'thu-3',
      kind: 'class',
      subject: 'M1 LAB',
      subtitle: 'practical lab',
      teacher: 'Prof. Arjun Mehta & TFs',
      startTime: '13:30',
      endTime: '15:30',
      location: 'MATH STUDIO 1',
      roomDetail: 'Block A · 1st Floor',
      batches: ['BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/m1-lab-a2',
    },
    {
      id: 'thu-4',
      kind: 'class',
      subject: 'SNAI LAB',
      subtitle: 'practical lab',
      teacher: 'Rohan Deshmukh & TFs',
      startTime: '13:30',
      endTime: '15:30',
      location: 'AI LAB 2',
      roomDetail: 'Innovation Wing · Ground Floor',
      batches: ['BATCH A1'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/snai-lab-a1',
    },
  ],
  5: [
    {
      id: 'fri-1',
      kind: 'class',
      subject: 'ENGLISH LEC',
      subtitle: 'communication & writing',
      teacher: 'Prof. Meera Iyer',
      startTime: '09:30',
      endTime: '11:00',
      location: 'CLASSROOM 4',
      roomDetail: 'Block A · 2nd Floor',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/english-lec',
    },
    {
      id: 'fri-2',
      kind: 'class',
      subject: 'PSP LEC',
      subtitle: 'computer science',
      teacher: 'Dr. Kavita Rao',
      startTime: '11:15',
      endTime: '12:30',
      location: 'CLASSROOM 8',
      roomDetail: 'Block A · 3rd Floor · Hybrid',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/psp-lec',
    },
    {
      id: 'fri-break',
      kind: 'break',
      label: 'RECESS / BREAK — LUNCH',
      startTime: '12:30',
      endTime: '14:00',
    },
    {
      id: 'fri-3',
      kind: 'class',
      subject: 'PSP CONTEST LAB',
      subtitle: 'practical assessment',
      teacher: 'Dr. Kavita Rao & TFs',
      startTime: '14:00',
      endTime: '16:00',
      location: 'CS LAB 1',
      roomDetail: 'Tech Block · 1st Floor',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/psp-contest-lab',
    },
  ],
  6: [
    {
      id: 'sat-1',
      kind: 'class',
      subject: 'PSP MENTORSHIP',
      subtitle: 'doubt clearing & peer review',
      teacher: 'Senior Mentors · CS A',
      startTime: '10:00',
      endTime: '11:30',
      location: 'CLASSROOM 8',
      roomDetail: 'Block A · 3rd Floor · Hybrid',
      batches: ['BATCH A1', 'BATCH A2'],
      status: 'Scheduled',
      joinUrl: 'https://my.newtonschool.co/live/psp-mentorship',
    },
  ],
};

export const INSTITUTIONAL_HOLIDAYS: PortalCalendarEvent[] = [
  {
    id: 'hol-2026-10-02',
    title: 'Gandhi Jayanti',
    date: '2026-10-02',
    note: 'National Holiday — Campus closed.',
    kind: 'holiday',
  },
  {
    id: 'hol-2026-10-20',
    title: 'Dussehra',
    date: '2026-10-20',
    note: 'Institutional festival holiday.',
    kind: 'holiday',
  },
  {
    id: 'hol-2026-11-08',
    title: 'Diwali',
    date: '2026-11-08',
    note: 'Festival of Lights — Campus closed.',
    kind: 'holiday',
  },
  {
    id: 'hol-2026-11-24',
    title: 'Guru Nanak Jayanti',
    date: '2026-11-24',
    note: 'Institutional holiday.',
    kind: 'holiday',
  },
  {
    id: 'hol-2026-12-25',
    title: 'Christmas Day',
    date: '2026-12-25',
    note: 'Institutional holiday — No lectures or labs scheduled.',
    kind: 'holiday',
  },
  {
    id: 'hol-2026-12-31',
    title: "New Year's Eve Recess",
    date: '2026-12-31',
    note: 'Winter academic break.',
    kind: 'holiday',
  },
  {
    id: 'hol-2027-01-01',
    title: "New Year's Day",
    date: '2027-01-01',
    note: 'Institutional holiday — Campus closed.',
    kind: 'holiday',
  },
  {
    id: 'hol-2027-01-14',
    title: 'Makar Sankranti / Pongal',
    date: '2027-01-14',
    note: 'Regional festival holiday.',
    kind: 'holiday',
  },
  {
    id: 'hol-2027-01-26',
    title: 'Republic Day',
    date: '2027-01-26',
    note: 'National Holiday — Campus closed.',
    kind: 'holiday',
  },
];

export const DEFAULT_SUBJECTS: PortalSubject[] = [
  { id: 'ap-robo-a', name: 'AP-Robo A', category: 'Theory', code: 'ROB-101' },
  { id: 'ap-robo-lab-a2', name: 'AP-Robo Lab A 2', category: 'Lab', code: 'ROB-101L' },
  { id: 'english-a', name: 'English A', category: 'Theory', code: 'ENG-101' },
  { id: 'maths-1-a', name: 'Maths 1 - A', category: 'Theory', code: 'MAT-101' },
  { id: 'maths-1-lab-a2', name: 'Maths 1 Lab A 2', category: 'Lab', code: 'MAT-101L' },
  { id: 'psp-a', name: 'PSP A', category: 'Theory', code: 'CSC-101' },
  { id: 'psp-lab-a2', name: 'PSP Lab A 2', category: 'Lab', code: 'CSC-101L' },
  { id: 'snai-a', name: 'SnAI A', category: 'Theory', code: 'SNI-101' },
  { id: 'snai-lab-a2', name: 'SnAI Lab A 2', category: 'Lab', code: 'SNI-101L' },
  { id: 'yoga-a2', name: 'YOGA A 2', category: 'Wellness', code: 'WEL-101' },
];

export const LECTURE_BREAKDOWN: LectureBreakdownRow[] = [
  { id: 'lb-1', subject: 'PSP A', code: 'CSC-101', instructor: 'Dr. Kavita Rao', attended: 24, total: 38, lastSession: '22 Dec' },
  { id: 'lb-2', subject: 'PSP Lab A 2', code: 'CSC-101L', instructor: 'Ananya Kulkarni', attended: 16, total: 24, lastSession: '22 Dec' },
  { id: 'lb-3', subject: 'Maths 1 - A', code: 'MAT-101', instructor: 'Prof. Arjun Mehta', attended: 20, total: 36, lastSession: '21 Dec' },
  { id: 'lb-4', subject: 'Maths 1 Lab A 2', code: 'MAT-101L', instructor: 'Prof. Arjun Mehta', attended: 11, total: 20, lastSession: '19 Dec' },
  { id: 'lb-5', subject: 'AP-Robo A', code: 'ROB-101', instructor: 'Dr. Vikram Nair', attended: 17, total: 31, lastSession: '21 Dec' },
  { id: 'lb-6', subject: 'AP-Robo Lab A 2', code: 'ROB-101L', instructor: 'Dr. Vikram Nair', attended: 10, total: 18, lastSession: '18 Dec' },
  { id: 'lb-7', subject: 'SnAI A', code: 'SNI-101', instructor: 'Rohan Deshmukh', attended: 14, total: 28, lastSession: '20 Dec' },
  { id: 'lb-8', subject: 'English A', code: 'ENG-101', instructor: 'Prof. Meera Iyer', attended: 12, total: 24, lastSession: '21 Dec' },
  { id: 'lb-9', subject: 'YOGA A 2', code: 'WEL-101', instructor: 'Acharya Siddharth Rao', attended: 8, total: 20, lastSession: '21 Dec' },
];

export const ASSIGNMENT_ROWS: AssignmentRow[] = [
  { id: 'as-1', title: 'Recursion & Backtracking Set 4', subject: 'PSP A', dueDate: '24 Dec 2026', status: 'Pending', score: '— / 100' },
  { id: 'as-2', title: 'Pointer Arithmetic Lab Sheet', subject: 'PSP Lab A 2', dueDate: '21 Dec 2026', status: 'Completed', score: '94 / 100' },
  { id: 'as-3', title: 'Eigenvalues Problem Set 6', subject: 'Maths 1 - A', dueDate: '23 Dec 2026', status: 'Pending', score: '— / 50' },
  { id: 'as-4', title: 'Matrix Transform Worksheet', subject: 'Maths 1 Lab A 2', dueDate: '20 Dec 2026', status: 'Completed', score: '46 / 50' },
  { id: 'as-5', title: 'Kinematics Dynamics Problem Set', subject: 'AP-Robo A', dueDate: '26 Dec 2026', status: 'Pending', score: '— / 100' },
  { id: 'as-6', title: 'Sensor Calibration Notebook', subject: 'AP-Robo Lab A 2', dueDate: '19 Dec 2026', status: 'Completed', score: '88 / 100' },
  { id: 'as-7', title: 'Linear Search vs Binary Search Analysis', subject: 'PSP A', dueDate: '17 Dec 2026', status: 'Completed', score: '96 / 100' },
  { id: 'as-8', title: 'Technical Essay Draft — Systems Ethics', subject: 'English A', dueDate: '15 Dec 2026', status: 'Late', score: '78 / 100' },
  { id: 'as-9', title: 'Decision Trees Case Study', subject: 'SnAI A', dueDate: '27 Dec 2026', status: 'Pending', score: '— / 100' },
  { id: 'as-10', title: 'Data Cleaning Notebook Lab 3', subject: 'SnAI Lab A 2', dueDate: '18 Dec 2026', status: 'Completed', score: '91 / 100' },
  { id: 'as-11', title: 'Daily Mindfulness Reflection Log', subject: 'YOGA A 2', dueDate: '28 Dec 2026', status: 'Completed', score: '20 / 20' },
];

export const CONTEST_ROWS: ContestRow[] = [
  { id: 'ct-1', title: 'Weekly Sprint #14 — Arrays & Sliding Window', subject: 'PSP A', date: '18 Dec 2026', status: 'Attempted', score: '340 / 400', rank: '#18' },
  { id: 'ct-2', title: 'Weekly Sprint #13 — Recursion Deep Dive', subject: 'PSP Lab A 2', date: '11 Dec 2026', status: 'Attempted', score: '380 / 400', rank: '#9' },
  { id: 'ct-3', title: 'Monthly Grand Prix — Semester 1', subject: 'PSP A', date: '04 Dec 2026', status: 'Attempted', score: '510 / 600', rank: '#24' },
  { id: 'ct-4', title: 'Linear Algebra Speed Challenge', subject: 'Maths 1 - A', date: '29 Nov 2026', status: 'Attempted', score: '180 / 200', rank: '#12' },
  { id: 'ct-5', title: 'Weekly Sprint #12 — Bit Manipulation', subject: 'PSP A', date: '27 Nov 2026', status: 'Missed', score: '— / 400', rank: '—' },
  { id: 'ct-6', title: 'Model Evaluation Mini-Sprint', subject: 'SnAI A', date: '22 Nov 2026', status: 'Attempted', score: '260 / 300', rank: '#15' },
  { id: 'ct-7', title: 'Autonomous Pathfinding Challenge', subject: 'AP-Robo A', date: '16 Nov 2026', status: 'Attempted', score: '295 / 400', rank: '#21' },
  { id: 'ct-8', title: 'Weekly Sprint #10 — Time Complexity Drill', subject: 'PSP Lab A 2', date: '13 Nov 2026', status: 'Attempted', score: '400 / 400', rank: '#4' },
];

export const QUIZ_ROWS: QuizRow[] = [
  { id: 'qz-1', title: 'Module 3 Spot Quiz — Pointers', subject: 'PSP A', date: '20 Dec 2026', status: 'Attempted', score: '8 / 10' },
  { id: 'qz-2', title: 'Debugging Lab Quick Quiz', subject: 'PSP Lab A 2', date: '18 Dec 2026', status: 'Attempted', score: '9 / 10' },
  { id: 'qz-3', title: 'Matrix Determinants Quick Check', subject: 'Maths 1 - A', date: '16 Dec 2026', status: 'Missed', score: '— / 10' },
  { id: 'qz-4', title: 'Vector Norms Check', subject: 'Maths 1 Lab A 2', date: '14 Dec 2026', status: 'Missed', score: '— / 10' },
  { id: 'qz-5', title: 'Kinematics Formula Pulse', subject: 'AP-Robo A', date: '12 Dec 2026', status: 'Attempted', score: '7 / 10' },
  { id: 'qz-6', title: 'Actuator Wiring Safety Quiz', subject: 'AP-Robo Lab A 2', date: '10 Dec 2026', status: 'Missed', score: '— / 10' },
  { id: 'qz-7', title: 'Probability Basics Warmup', subject: 'SnAI A', date: '09 Dec 2026', status: 'Missed', score: '— / 10' },
  { id: 'qz-8', title: 'Feature Scaling Spot Check', subject: 'SnAI Lab A 2', date: '05 Dec 2026', status: 'Missed', score: '— / 10' },
  { id: 'qz-9', title: 'Loops & Conditionals Checkpoint', subject: 'PSP A', date: '02 Dec 2026', status: 'Attempted', score: '9 / 10' },
  { id: 'qz-10', title: 'Grammar & Clarity Check #2', subject: 'English A', date: '26 Nov 2026', status: 'Missed', score: '— / 10' },
];

export const LEADERBOARD_SKELETON_ROWS = [
  { rank: 1, batch: "B'26-CS A" },
  { rank: 2, batch: "B'26-CS A" },
  { rank: 3, batch: "B'26-CS B" },
  { rank: 4, batch: "B'26-CS A" },
  { rank: 5, batch: "B'26-CS C" },
];

const CUSTOM_EVENTS_STORAGE_KEY = 'tohu_portal_custom_events';

export function readCustomEvents(): PortalCalendarEvent[] {
  try {
    const raw = localStorage.getItem(CUSTOM_EVENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PortalCalendarEvent =>
        Boolean(item && typeof item.id === 'string' && typeof item.title === 'string' && typeof item.date === 'string')
    );
  } catch {
    return [];
  }
}

export function saveCustomEvents(events: PortalCalendarEvent[]): void {
  try {
    localStorage.setItem(CUSTOM_EVENTS_STORAGE_KEY, JSON.stringify(events));
  } catch {
    // ignore storage quota errors
  }
}

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function getMondayOfWeek(date: Date): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay(); // 0=Sun, 1=Mon...
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

export function formatLongDateHeading(date: Date): string {
  const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
  const day = date.getDate();
  const month = date.toLocaleDateString('en-US', { month: 'short' });
  const year = date.getFullYear();
  return `${weekday} — ${day} ${month} ${year}`;
}

export function formatDisplayTime(time24?: string): string {
  if (!time24) return '';
  return time24.trim();
}

export function getClassesForDate(
  date: Date,
  batchFilter: TimetableBatchFilter = 'ALL BATCHES'
): TimetableClassItem[] {
  const key = toDateKey(date);
  const isHoliday = INSTITUTIONAL_HOLIDAYS.some((h) => h.date === key);
  const jsDay = date.getDay();
  if (isHoliday || jsDay === 0) return [];
  const entries = WEEKLY_TIMETABLE[jsDay] ?? [];
  return entries.filter((entry): entry is TimetableClassItem => {
    if (entry.kind !== 'class') return false;
    if (batchFilter === 'ALL BATCHES') return true;
    return entry.batches.includes(batchFilter);
  });
}
