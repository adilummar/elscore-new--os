import { AvailabilityWindow } from './tutor-availability';

/** What the API sends about tutors for a subject. The server decides availability; the page only shows it. */
export type SessionStatus =
  | 'AVAILABLE'
  | 'OCCUPIED'
  | 'NOT_WORKING_DAY'
  | 'NOT_CONFIGURED'
  | 'OUTSIDE_HOURS'
  | 'BREAK'
  | 'LEAVE'
  | 'HOLIDAY'
  | 'DAY_OFF'
  | 'BLOCKED';

/** One real date a class falls on, and whether the tutor is free then. */
export interface DateCheck {
  date: string;
  status: SessionStatus;
  reason: string;
}
export type Verdict = 'FULL' | 'PARTIAL' | 'NONE' | 'NOT_ELIGIBLE';

export interface TutorSessionView {
  key: string;
  label: string;
  /** 0 = Sunday ... 6 = Saturday, and the class time as minutes from midnight. */
  dayNumber: number;
  startMinute: number;
  endMinute: number;
  status: SessionStatus;
  statusLabel: string;
  reason: string;
  /** Set when the schedule has a start date: the result on each real date. */
  dates?: DateCheck[];
}

export interface TutorView {
  tutorProfileId: string;
  name: string;
  initials: string;
  photoUrl: string | null;
  subjects: string[];
  levels: string[];
  hours: string;
  verdict: Verdict;
  summary: string;
  availableCount: number;
  total: number;
  sessions: TutorSessionView[];
  ineligible: string | null;
  canAssign: boolean;
  isCurrent: boolean;
  /** Set when the schedule has a start date: how many of the real class dates are free. */
  dateTotals: { available: number; total: number } | null;
  /** What separates two fully available tutors: students taught now and years of teaching. Absent from an older API. */
  currentStudents?: number;
  experienceYears?: number | null;
  /** The one tutor the list suggests: fully available, then the lighter load, then the more experienced. */
  recommended?: boolean;
  /** Taught this student's demo in this subject. Absent from an older API. */
  demoTutor?: boolean;
}

/** Who taught the student's completed demo in a subject. */
export interface DemoTutorView {
  subjectId: string;
  tutorProfileId: string | null;
  tutorName: string;
}

/** The Demo Coordinator of the student's latest demo in a subject. */
export interface DemoCoordinatorView {
  subjectId: string;
  coordinatorName: string;
}

export interface AssignmentView {
  id: string;
  subjectId: string;
  subjectName: string;
  status: 'ACTIVE' | 'NEEDS_REVIEW' | 'ENDED';
  tutorProfileId: string;
  tutorName: string;
  initials: string;
  photoUrl: string | null;
  subjects: string[];
  levels: string[];
  sessions: string[];
  reviewDetail: { reason?: string; sessions?: Array<{ key: string; label: string; status: SessionStatus; reason: string }> } | null;
  assignedAt: string;
  /** The Google Meet link of this student's classes in this subject, or null when none has been added. */
  meetLink?: string | null;
}

export interface CandidateList {
  subjectId: string;
  subjectName: string;
  gradeId: string;
  gradeName: string;
  ready: boolean;
  notReady: string | null;
  sessions: Array<{ key: string; label: string }>;
  tutors: TutorView[];
  /** Why the demo tutor is not in the list. Absent from an older API. */
  demoTutorNote?: string | null;
  current: AssignmentView | null;
  canUpdateAvailability: boolean;
  /** When nobody is free at the chosen times: start times at which a tutor is free for every class. Absent from an older API. */
  freeTimes?: Array<{ start: string; tutorProfileId: string; tutorName: string }>;
  /** Set when the classes are already running: the date a newly chosen tutor takes over. */
  startsOn?: string | null;
}

/** "UAE time" for Asia/Dubai: the clock that class times are kept in. */
export function zoneLabel(timeZone: string | undefined): string {
  if (!timeZone || timeZone === 'Asia/Dubai') return 'UAE time';
  if (timeZone === 'Asia/Kolkata' || timeZone === 'Asia/Calcutta') return 'India time';
  return `${(timeZone.split('/').pop() ?? timeZone).replace(/_/g, ' ')} time`;
}

/** Everything a subject card needs to show and change its tutor. Each call goes to the API, which checks it again. */
export interface TutorTools {
  assignments: AssignmentView[];
  /** The tutors the family met in the demos, one per subject. */
  demoTutors?: DemoTutorView[];
  /** Who coordinates each demo. Absent from an older API. */
  demoCoordinators?: DemoCoordinatorView[];
  /** The assigned Mentor, while the workflow runs and the meeting is open. */
  canAssign: boolean;
  /** Subjects of an Active student whose classes have started: they cannot be removed, and a new schedule or tutor starts tomorrow. */
  lockedSubjectIds?: string[];
  /** Subjects are added from the Subjects list with the hours the parent agreed, so the schedule does not offer a second way. */
  addFromListOnly?: boolean;
  /** HR staff and the tutor themselves. A Mentor sees who to ask instead. */
  canManageAvailability: boolean;
  loadCandidates: (subjectId: string) => Promise<CandidateList>;
  /** The same ranked list for a schedule that is still being edited. Nothing is saved. */
  previewCandidates?: (subjectId: string, draft: unknown) => Promise<CandidateList>;
  /** The assigned Mentor, while the student is being activated or is Active: may keep a subject's Meet link. */
  canEditMeetLink?: boolean;
  setMeetLink?: (subjectId: string, link: string) => Promise<void>;
  assign: (subjectId: string, tutorProfileId: string) => Promise<void>;
  /** Saves the schedule as it is on the page. Resolves false when it was refused; the schedule card then says why. */
  saveSchedule?: () => Promise<boolean>;
  /** The time zone class times are kept in. */
  timeZone?: string;
  remove: (subjectId: string, reason?: string) => Promise<void>;
  loadAvailability: (tutorProfileId: string) => Promise<{ name: string; windows: AvailabilityWindow[] }>;
  saveAvailability: (tutorProfileId: string, windows: AvailabilityWindow[]) => Promise<void>;
}

export const VERDICT_TONE: Record<Verdict, 'green' | 'amber' | 'red' | 'neutral'> = { FULL: 'green', PARTIAL: 'amber', NONE: 'red', NOT_ELIGIBLE: 'neutral' };
export const SESSION_TONE: Record<SessionStatus, 'green' | 'amber' | 'red' | 'neutral'> = {
  AVAILABLE: 'green',
  OCCUPIED: 'red',
  NOT_WORKING_DAY: 'red',
  NOT_CONFIGURED: 'neutral',
  OUTSIDE_HOURS: 'red',
  BREAK: 'amber',
  LEAVE: 'amber',
  HOLIDAY: 'amber',
  DAY_OFF: 'amber',
  BLOCKED: 'amber',
};

export const STATUS_LABELS: Record<SessionStatus, string> = {
  AVAILABLE: 'Available',
  OCCUPIED: 'Occupied',
  NOT_WORKING_DAY: 'Not working this day',
  NOT_CONFIGURED: 'Availability not configured',
  OUTSIDE_HOURS: 'Outside working hours',
  BREAK: 'Break time',
  LEAVE: 'On leave',
  HOLIDAY: 'Public holiday',
  DAY_OFF: 'Non-working date',
  BLOCKED: 'Time blocked',
};

/** A session the Mentor could fix by adding working hours. An occupied session cannot be fixed that way. */
export const needsHours = (status: SessionStatus) => status === 'NOT_WORKING_DAY' || status === 'NOT_CONFIGURED' || status === 'OUTSIDE_HOURS';
