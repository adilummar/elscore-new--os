import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { MentoringTutorAssignmentStatus, Prisma } from '@prisma/client';

import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';
import { AvailabilityWindow, DayNumber, minutesToClock } from '../tutor/tutor-availability';
import { DayTimetable, HORIZON_WEEKS, LEGACY_ANCHOR, addDays, checkWindow, describeDate, otherWeekOfCycle, resolveDay } from '../tutor/tutor-calendar';
import { TutorRef, loadCalendars, stoppedActivationIds } from '../tutor/tutor-calendar.data';

import { checkMeetLink } from './class-workspace';
import { MentoringAllocationService } from './mentoring-allocation.service';
import { SUBJECT_RUNNING_MESSAGE, assertSubjectsOpen, businessDate, loadLockedActivation, runningSubjectIds } from './mentoring-guards';
import { stableJson } from './mentoring-handover-fields';
import { MentoringHistoryService } from './mentoring-history.service';
import { reconcileSectionVerifications } from './section-verification';
import { ScheduleValue, SubjectSchedule, conflictMessage, findConflicts, isScheduleValue, minutesToTime, parseSchedule, setAllStarts } from './subject-schedule';
import {
  BusyBlock,
  FreeTime,
  MatchTarget,
  RequiredSession,
  SESSION_STATUS_LABELS,
  SessionCheck,
  StoredSession,
  TutorFacts,
  TutorMatch,
  Verdict,
  busyFromDatedBooking,
  busyFromStored,
  checkSession,
  checkSessionDates,
  describeHours,
  describeMatch,
  evaluateTutor,
  evaluateTutorDates,
  freeTimes,
  rankMatches,
  requiredSessions,
  toStoredSessions,
  DATED_BOOKING_HORIZON_DAYS,
} from './tutor-matching';

const SCHEDULE_FIELD = 'timetable.schedule';
const LIVE: MentoringTutorAssignmentStatus[] = ['ACTIVE', 'NEEDS_REVIEW'];
/** Activation statuses in which the assigned Mentor may keep a subject's Meet link. */
const MEET_LINK_STATUSES: ReadonlySet<string> = new Set(['ACTIVATION_IN_PROGRESS', 'ACTIVATED']);
/** What class reminders are filed under. */
const CLASS_ENTITY = 'ClassSession';
const DATED_STATUSES = new Set(['SCHEDULED', 'ASSIGNED', 'IN_PROGRESS']);

interface TutorRecord extends TutorFacts {
  userId: string;
  employeeId: string;
  subjectNames: string[];
  gradeNames: string[];
}

export interface TutorSessionView extends SessionCheck {
  statusLabel: string;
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
  /** Date-wise check only: how many of the real class dates are free. */
  dateTotals: { available: number; total: number } | null;
  /** Students this tutor teaches now, and years of teaching: what separates two fully available tutors. */
  currentStudents: number;
  experienceYears: number | null;
  /** The one tutor the list suggests: fully available first, then the lighter load, then the more experienced. */
  recommended: boolean;
  /** Taught this student's demo in this subject. */
  demoTutor: boolean;
}

/** Who taught this student's completed demo in a subject. tutorProfileId is null when that person has no tutor profile. */
export interface DemoTutorView {
  subjectId: string;
  tutorProfileId: string | null;
  tutorName: string;
}

/** The Demo Coordinator who handles, or handled, this student's demo in a subject. */
export interface DemoCoordinatorView {
  subjectId: string;
  coordinatorName: string;
}

export interface AssignmentView {
  id: string;
  subjectId: string;
  subjectName: string;
  status: MentoringTutorAssignmentStatus;
  tutorProfileId: string;
  tutorName: string;
  initials: string;
  photoUrl: string | null;
  subjects: string[];
  levels: string[];
  /** The classes the tutor was confirmed for, in words. */
  sessions: string[];
  /** Why the assignment needs review, with the sessions that no longer fit. */
  reviewDetail: unknown;
  assignedAt: Date;
  /** The Google Meet link of this student's classes in this subject, or null when none has been added. */
  meetLink: string | null;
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
  /** Why the tutor who taught the demo is not in the list, or null when they are listed or there was no demo. */
  demoTutorNote: string | null;
  current: AssignmentView | null;
  canUpdateAvailability: boolean;
  /** When nobody is free at the chosen times: start times at which a tutor is free for every class. */
  freeTimes: Array<{ start: string; tutorProfileId: string; tutorName: string }>;
  /** Set when the classes are already running: the date a newly chosen tutor takes over. */
  startsOn: string | null;
}

/** What the class times and dates of a subject are for a tutor chosen today. */
interface Booking {
  /** The schedule to match against. Its start date is moved on when the saved one has passed. */
  subject: SubjectSchedule;
  /** The same classes, with week 1 and 2 swapped when the cycle counted from the new start would put them in the wrong week. */
  required: RequiredSession[];
  startDate: Date | null;
  /** The classes are running, so the tutor chosen now takes over from an earlier one. */
  running: boolean;
  today: string | null;
}

/** One checker for a list of tutors: the whole verdict, or only whether a tutor is free for one class. */
interface Checker {
  tutors: Map<string, TutorRecord>;
  check: (t: TutorRecord, required: RequiredSession[]) => TutorMatch | null;
  free: (t: TutorRecord, session: RequiredSession) => boolean;
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('');

const minutesOf = (d: Date) => d.getUTCHours() * 60 + d.getUTCMinutes();

/** The part of a subject schedule a tutor is confirmed against. A change to any of it needs the tutor re-checked. */
function coreOf(subject: Pick<SubjectSchedule, 'frequency' | 'gradeId' | 'startDate'>, sessions: StoredSession[]) {
  // The start date joins the comparison only when there is one, so assignments made before dates existed compare as before.
  return { frequency: subject.frequency, gradeId: subject.gradeId, sessions, ...(subject.startDate ? { startDate: subject.startDate } : {}) };
}

/** Was this booking made for the days and times the subject has now? */
export function bookedAs(snapshot: unknown, subject: SubjectSchedule): boolean {
  const core = (snapshot as { core?: unknown } | null)?.core;
  const required = requiredSessions(subject);
  return core === undefined || (required.ok && stableJson(core) === stableJson(coreOf(subject, toStoredSessions(required.sessions))));
}

const dayText = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const asDate = (day: string | undefined) => (day ? new Date(`${day}T00:00:00Z`) : null);

/**
 * Tutor selection for a subject of a student's schedule. Everything that decides whether a tutor can teach is decided
 * here on the server: the page only shows what this service returns, and an assignment is checked again inside a
 * transaction that holds the student's row and the tutor's row, so two Mentors cannot book the same time.
 */
@Injectable()
export class MentoringTutorService {
  private readonly logger = new Logger(MentoringTutorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly history: MentoringHistoryService,
  ) {}

  // ─── Reading ───────────────────────────────────────────────────────────────

  private async storedSchedule(db: PrismaTxClient, handoverId: string | null): Promise<ScheduleValue | null> {
    if (!handoverId) return null;
    const row = await db.enrollmentHandoverField.findUnique({ where: { handoverId_fieldKey: { handoverId, fieldKey: SCHEDULE_FIELD } } });
    return row && isScheduleValue(row.value) ? row.value : null;
  }

  /** Tutors as calendar references, with their names, for readers that only need a tutor's hours and name. */
  async refsFor(ids: string[]): Promise<Array<TutorRef & { name: string }>> {
    const found = await this.loadTutors(this.prisma, ids);
    return [...found.values()].map((t) => ({ tutorProfileId: t.tutorProfileId, userId: t.userId, employeeId: t.employeeId, windows: t.windows, name: t.name }));
  }

  /** Working hours, subjects, levels and status for the tutors, by profile id. */
  private async loadTutors(db: PrismaTxClient, ids: string[]): Promise<Map<string, TutorRecord>> {
    const out = new Map<string, TutorRecord>();
    if (ids.length === 0) return out;
    const [profiles, subjectLinks, gradeLinks, slots] = await Promise.all([
      db.tutorProfile.findMany({ where: { id: { in: ids } } }),
      db.tutorSubject.findMany({ where: { tutorProfileId: { in: ids }, isActive: true } }),
      db.tutorGrade.findMany({ where: { tutorProfileId: { in: ids }, isActive: true } }),
      db.tutorAvailabilitySlot.findMany({ where: { tutorProfileId: { in: ids }, isActive: true } }),
    ]);
    const [employees, subjects, grades] = await Promise.all([
      db.employee.findMany({ where: { id: { in: profiles.map((p) => p.employeeId) } } }),
      db.subject.findMany({ where: { id: { in: subjectLinks.map((l) => l.subjectId) } } }),
      db.grade.findMany({ where: { id: { in: gradeLinks.map((l) => l.gradeId) } } }),
    ]);
    const subjectName = new Map(subjects.map((s) => [s.id, s.name]));
    const gradeName = new Map(grades.map((g) => [g.id, g.name]));
    for (const p of profiles) {
      const employee = employees.find((e) => e.id === p.employeeId);
      const windows: AvailabilityWindow[] = slots
        .filter((s) => s.tutorProfileId === p.id)
        .map((s) => ({ day: s.dayOfWeek as DayNumber, start: minutesToClock(minutesOf(s.startTime)), end: minutesToClock(minutesOf(s.endTime)) }));
      const mySubjects = subjectLinks.filter((l) => l.tutorProfileId === p.id);
      const myGrades = gradeLinks.filter((l) => l.tutorProfileId === p.id);
      out.set(p.id, {
        tutorProfileId: p.id,
        userId: employee?.userId ?? '',
        employeeId: p.employeeId,
        name: employee ? `${employee.firstName} ${employee.lastName}`.trim() : 'Tutor',
        photoUrl: p.profilePhotoUrl ?? null,
        active: p.tutorOperationalStatus === 'ACTIVE' && employee?.employmentStatus === 'ACTIVE',
        subjectIds: mySubjects.map((l) => l.subjectId),
        gradeIds: myGrades.map((l) => l.gradeId),
        windows,
        subjectNames: mySubjects.map((l) => subjectName.get(l.subjectId) ?? '').filter(Boolean).sort(),
        gradeNames: myGrades.map((l) => gradeName.get(l.gradeId) ?? '').filter(Boolean).sort(),
      });
    }
    return out;
  }

  /**
   * Everything already booked for these tutors: their other recurring assignments (another student's, or another
   * subject of this student) and dated bookings such as demos. `ignoreAssignmentId` leaves out the assignment being
   * re-checked, so a tutor never clashes with themselves.
   */
  private async busyFor(
    db: PrismaTxClient,
    tutors: Map<string, TutorRecord>,
    ctx: { activationId: string; subjectId: string; ignoreAssignmentId?: string },
  ): Promise<Map<string, BusyBlock[]>> {
    const out = new Map<string, BusyBlock[]>([...tutors.keys()].map((id) => [id, []]));
    const ids = [...tutors.keys()];
    if (ids.length === 0) return out;

    const [assignments, rows] = await Promise.all([
      db.mentoringTutorAssignment.findMany({ where: { tutorProfileId: { in: ids }, status: { in: LIVE } } }),
      db.mentoringTutorAssignmentSession.findMany({ where: { tutorProfileId: { in: ids } } }),
    ]);
    const stopped = await stoppedActivationIds(db, assignments);
    const byId = new Map(assignments.filter((a) => !stopped.has(a.activationId)).map((a) => [a.id, a]));
    for (const row of rows) {
      const a = byId.get(row.assignmentId);
      if (!a || a.id === ctx.ignoreAssignmentId) continue;
      // The current tutor of this very subject is being replaced or re-checked, so it is not a clash.
      if (a.activationId === ctx.activationId && a.subjectId === ctx.subjectId) continue;
      out.get(row.tutorProfileId)?.push(
        busyFromStored(
          { dayNumber: row.dayOfWeek as DayNumber, frequency: row.frequency as StoredSession['frequency'], week: (row.week as 1 | 2 | null) ?? null, occurrences: row.occurrences as StoredSession['occurrences'], startMinute: row.startMinute, endMinute: row.endMinute },
          a.activationId === ctx.activationId ? 'THIS_STUDENT' : 'ANOTHER_STUDENT',
        ),
      );
    }

    // One-off bookings in the next few weeks: demo sessions the tutor is assigned to and classes already scheduled.
    const userIds = [...tutors.values()].map((t) => t.userId).filter(Boolean);
    const profileOf = new Map([...tutors.values()].map((t) => [t.userId, t.tutorProfileId]));
    const now = new Date();
    const horizon = new Date(now.getTime() + DATED_BOOKING_HORIZON_DAYS * 86_400_000);
    const zone = process.env.SYSTEM_TIMEZONE ?? 'Asia/Dubai';
    if (userIds.length > 0) {
      const [demos, classes] = await Promise.all([
        db.demoSessionTutorAssignment.findMany({ where: { tutorId: { in: userIds }, status: 'ACTIVE' }, include: { session: true } }),
        db.tutorClassRecord.findMany({ where: { tutorId: { in: userIds }, cancellation: 'NOT_CANCELLED', scheduledStart: { gte: now, lte: horizon } } }),
      ]);
      for (const d of demos) {
        const s = d.session;
        if (!s || !DATED_STATUSES.has(s.status) || s.scheduledEnd < now || s.scheduledStart > horizon) continue;
        const block = busyFromDatedBooking(s.scheduledStart, s.scheduledEnd, zone);
        const profileId = profileOf.get(d.tutorId);
        if (block && profileId) out.get(profileId)?.push(block);
      }
      for (const c of classes) {
        const block = busyFromDatedBooking(c.scheduledStart, c.scheduledEnd, zone);
        const profileId = profileOf.get(c.tutorId);
        if (block && profileId) out.get(profileId)?.push(block);
      }
    }
    return out;
  }

  /**
   * Decides, for each tutor, whether they can teach every class of this subject. With a start date the check is made on
   * the tutor's real calendar for each real date (leave, holidays, extra hours, blocked time and every booked class);
   * without one it falls back to the week pattern. Every caller goes through here, so the list, the assignment and the
   * re-check can never disagree.
   */
  private async matchTutors(
    db: PrismaTxClient,
    listed: Map<string, TutorRecord>,
    subject: SubjectSchedule,
    required: RequiredSession[],
    target: MatchTarget,
    ctx: { activationId: string; ignoreAssignmentId?: string },
  ): Promise<Map<string, TutorMatch>> {
    const checker = await this.checkerFor(db, listed, subject, target, ctx);
    const out = new Map<string, TutorMatch>();
    for (const t of checker.tutors.values()) {
      const match = checker.check(t, required);
      if (match) out.set(t.tutorProfileId, match);
    }
    return out;
  }

  private async checkerFor(db: PrismaTxClient, listed: Map<string, TutorRecord>, subject: SubjectSchedule, target: MatchTarget, ctx: { activationId: string; ignoreAssignmentId?: string }): Promise<Checker> {
    const tutors = await this.withDemoTutor(db, listed, target, ctx.activationId);
    const startDate = subject.startDate;
    if (startDate) {
      const refs: TutorRef[] = [...tutors.values()].map((t) => ({ tutorProfileId: t.tutorProfileId, userId: t.userId, employeeId: t.employeeId, windows: t.windows }));
      const calendars = await loadCalendars(db, refs, {
        from: startDate,
        to: addDays(startDate, HORIZON_WEEKS * 7 - 1),
        withStudentNames: false,
        timeZone: process.env.SYSTEM_TIMEZONE ?? 'Asia/Dubai',
        forSubject: { activationId: ctx.activationId, subjectId: subject.subjectId, ignoreAssignmentId: ctx.ignoreAssignmentId },
      });
      const days = new Map<string, DayTimetable>();
      return {
        tutors,
        check: (t, required) => {
          const calendar = calendars.get(t.tutorProfileId);
          return calendar ? evaluateTutorDates(required, t, calendar, target, startDate) : null;
        },
        free: (t, session) => {
          const calendar = calendars.get(t.tutorProfileId);
          if (!calendar) return false;
          const dayAt = (date: string) => {
            const key = `${t.tutorProfileId}:${date}`;
            const day = days.get(key) ?? resolveDay(calendar, date);
            days.set(key, day);
            return day;
          };
          return checkSessionDates(session, calendar, startDate, HORIZON_WEEKS, dayAt).status === 'AVAILABLE';
        },
      };
    }
    const busy = await this.busyFor(db, tutors, { activationId: ctx.activationId, subjectId: subject.subjectId, ignoreAssignmentId: ctx.ignoreAssignmentId });
    return {
      tutors,
      check: (t, required) => evaluateTutor(required, t, busy.get(t.tutorProfileId) ?? [], target),
      free: (t, session) => checkSession(session, t.windows, busy.get(t.tutorProfileId) ?? []).status === 'AVAILABLE',
    };
  }

  /**
   * The dates and weeks a tutor chosen now is matched and booked for. While the student is being activated that is the saved schedule. Once
   * the student is Active a start date that has passed is moved on to tomorrow, and a subject whose classes are running always changes hands
   * tomorrow. Bi-weekly classes stay in the weeks they already fall in.
   */
  private async bookingFor(
    db: PrismaTxClient,
    activation: { activatedAt?: Date | null },
    subject: SubjectSchedule,
    required: RequiredSession[],
    current: { id: string; startDate: Date | null; scheduleSnapshot: Prisma.JsonValue } | null,
  ): Promise<Booking> {
    if (!activation.activatedAt) return { subject, required, startDate: asDate(subject.startDate), running: false, today: null };
    const today = await businessDate(db);
    const tomorrow = addDays(today, 1);
    const running = !!current && (!current.startDate || (dayText(current.startDate) as string) <= today);
    const earliest = running ? tomorrow : today;
    const start = subject.startDate && subject.startDate >= earliest ? subject.startDate : tomorrow;

    let swap = false;
    if (subject.frequency === 'BIWEEKLY') {
      const sameClasses = !!current && stableJson((current.scheduleSnapshot as { core?: unknown } | null)?.core) === stableJson(coreOf(subject, toStoredSessions(required)));
      if (current && sameClasses) {
        // The classes as they are booked now decide, so a second change of tutor keeps the weeks as well.
        const rows = await db.mentoringTutorAssignmentSession.findMany({ where: { assignmentId: current.id } });
        const swappedNow = rows.some((r) => !required.some((s) => s.dayNumber === r.dayOfWeek && s.start === r.startMinute && (s.week ?? null) === (r.week ?? null)));
        swap = swappedNow !== otherWeekOfCycle(dayText(current.startDate) ?? LEGACY_ANCHOR, start);
      } else if (subject.startDate) swap = otherWeekOfCycle(subject.startDate, start);
    }
    return {
      // Without a start date a new subject is matched by its week pattern, as before. Running classes are matched on real dates.
      subject: subject.startDate || running ? { ...subject, startDate: start } : subject,
      required: swap ? required.map((s) => ({ ...s, week: s.week === 2 ? (1 as const) : (2 as const), weeks: s.week === 2 ? [1, 3] : [2, 4] })) : required,
      startDate: asDate(start),
      running,
      today,
    };
  }

  /**
   * The tutor who taught this student's demo in the subject may teach it to this student even when their profile does not list the subject
   * or level (owner decision 2026-12-28). They must still be active and free. The profile itself is not changed.
   */
  private async withDemoTutor(db: PrismaTxClient, tutors: Map<string, TutorRecord>, target: MatchTarget, activationId: string): Promise<Map<string, TutorRecord>> {
    const lacking = [...tutors.values()].filter((t) => !t.subjectIds.includes(target.subjectId) || !t.gradeIds.includes(target.gradeId));
    if (lacking.length === 0) return tutors;
    const activation = await db.mentoringActivation.findUnique({ where: { id: activationId }, select: { studentId: true } });
    const demo = activation && (await this.demoTutorsFor(activation.studentId, db)).find((d) => d.subjectId === target.subjectId);
    const tutor = lacking.find((t) => t.tutorProfileId === demo?.tutorProfileId);
    if (!tutor) return tutors;
    return new Map(tutors).set(tutor.tutorProfileId, { ...tutor, subjectIds: [...tutor.subjectIds, target.subjectId], gradeIds: [...tutor.gradeIds, target.gradeId] });
  }

  /** The saved subject schedule a tutor is matched against, or the reason it cannot be matched yet. */
  private async subjectTarget(
    db: PrismaTxClient,
    handoverId: string | null,
    subjectId: string,
  ): Promise<{ ok: true; subject: SubjectSchedule; required: RequiredSession[]; target: MatchTarget } | { ok: false; message: string; subject?: SubjectSchedule }> {
    const schedule = await this.storedSchedule(db, handoverId);
    const subject = schedule?.subjects.find((s) => s.subjectId === subjectId);
    if (!subject) return { ok: false, message: 'Save the schedule with this subject first. Tutors are matched against the saved schedule.' };
    const required = requiredSessions(subject);
    if (!required.ok) return { ok: false, message: required.message, subject };
    return {
      ok: true,
      subject,
      required: required.sessions,
      target: { subjectId: subject.subjectId, subjectName: subject.subjectName, gradeId: subject.gradeId, gradeName: subject.gradeName },
    };
  }

  private viewOf(tutor: TutorRecord, match: TutorMatch, currentTutorId: string | null): TutorView {
    return {
      tutorProfileId: tutor.tutorProfileId,
      name: tutor.name,
      initials: initialsOf(tutor.name),
      photoUrl: tutor.photoUrl,
      subjects: tutor.subjectNames,
      levels: tutor.gradeNames,
      hours: describeHours(tutor.windows),
      verdict: match.verdict,
      summary: describeMatch(match),
      availableCount: match.availableCount,
      total: match.total,
      sessions: match.sessions.map((s) => ({ ...s, statusLabel: SESSION_STATUS_LABELS[s.status] })),
      ineligible: match.ineligible,
      canAssign: match.canAssign,
      isCurrent: tutor.tutorProfileId === currentTutorId,
      dateTotals: match.dateTotals ?? null,
      currentStudents: 0,
      experienceYears: null,
      recommended: false,
      demoTutor: false,
    };
  }

  /**
   * A schedule that is still being edited on the page, matched in the same way as a saved one so the tutor list can follow the days and
   * times as they are chosen. Nothing is saved. Every field is checked against the master lists, like a save.
   */
  private async draftTarget(db: PrismaTxClient, subjectId: string, draft: unknown): Promise<Awaited<ReturnType<MentoringTutorService['subjectTarget']>>> {
    const [subjects, grades] = await Promise.all([db.subject.findMany({ where: { isActive: true } }), db.grade.findMany()]);
    const parsed = parseSchedule({ version: 2, subjects: [draft] }, { subjects: subjects.map((x) => ({ id: x.id, name: x.name })), grades: grades.map((g) => ({ id: g.id, name: g.name })) });
    if (!parsed.ok) return { ok: false, message: parsed.message };
    const subject = parsed.value.subjects[0];
    if (!subject || subject.subjectId !== subjectId) return { ok: false, message: 'The schedule is for a different subject. Reload the page and try again.' };
    const required = requiredSessions(subject);
    if (!required.ok) return { ok: false, message: required.message, subject };
    return { ok: true, subject, required: required.sessions, target: { subjectId: subject.subjectId, subjectName: subject.subjectName, gradeId: subject.gradeId, gradeName: subject.gradeName } };
  }

  /** The tutors who teach this subject, ranked, with the reason for every session that does not fit. Assigned Mentor only. */
  async candidates(activationId: string, subjectId: string, userId: string, canUpdateAvailability: boolean, perms?: ReadonlySet<string>, draft?: unknown): Promise<CandidateList> {
    const db = this.prisma as unknown as PrismaTxClient;
    const activation = await db.mentoringActivation.findUnique({ where: { id: activationId }, include: { stages: true } });
    if (!activation) throw new NotFoundException('Student not found');
    MentoringAllocationService.assertCanManageSubjects(activation, userId, perms);
    assertSubjectsOpen(activation);

    const [resolved, current] = await Promise.all([draft === undefined ? this.subjectTarget(db, activation.handoverId, subjectId) : this.draftTarget(db, subjectId, draft), this.currentAssignment(db, activationId, subjectId)]);
    const currentView = current ? (await this.assignmentViews(db, [current]))[0] : null;
    const subject = resolved.subject;
    const base = {
      subjectId,
      subjectName: subject?.subjectName ?? '',
      gradeId: subject?.gradeId ?? '',
      gradeName: subject?.gradeName ?? '',
      current: currentView,
      canUpdateAvailability,
    };
    if (!resolved.ok) return { ...base, ready: false, notReady: resolved.message, sessions: [], tutors: [], demoTutorNote: null, freeTimes: [], startsOn: null };
    const booking = await this.bookingFor(db, activation, resolved.subject, resolved.required, current);

    const links = await db.tutorSubject.findMany({ where: { subjectId, isActive: true } });
    // The demo tutor is always listed, even when their profile does not have this subject.
    const demo = (await this.demoTutorsFor(activation.studentId)).find((d) => d.subjectId === subjectId);
    const demoTutorId = demo?.tutorProfileId ?? null;
    const tutors = await this.loadTutors(db, [...new Set([...links.map((l) => l.tutorProfileId), ...(demoTutorId ? [demoTutorId] : [])])]);
    const checker = await this.checkerFor(db, tutors, booking.subject, resolved.target, { activationId });
    const matches = new Map([...checker.tutors.values()].map((t) => [t.tutorProfileId, checker.check(t, booking.required)]));
    // What separates two fully available tutors: how many students each already teaches, and their years of teaching.
    const profileIds = [...tutors.keys()];
    const [loadRows, profiles] = await Promise.all([
      db.mentoringTutorAssignment.groupBy({ by: ['tutorProfileId'], where: { tutorProfileId: { in: profileIds }, status: { in: LIVE } }, _count: { _all: true } }),
      db.tutorProfile.findMany({ where: { id: { in: profileIds } }, select: { id: true, teachingExperience: true } }),
    ]);
    const loadOf = new Map(loadRows.map((r) => [r.tutorProfileId, r._count._all]));
    const yearsOf = new Map(profiles.map((p) => [p.id, p.teachingExperience ?? null]));
    const items = [...tutors.values()].map((t) => {
      const match = matches.get(t.tutorProfileId) as TutorMatch;
      const view = { ...this.viewOf(t, match, current?.tutorProfileId ?? null), currentStudents: loadOf.get(t.tutorProfileId) ?? 0, experienceYears: yearsOf.get(t.tutorProfileId) ?? null, demoTutor: t.tutorProfileId === demoTutorId };
      return { name: t.name, match, load: view.currentStudents, experience: view.experienceYears ?? 0, view };
    });
    // Whoever took the student's demo in this subject is the first choice: listed first, and recommended whenever they are free.
    const byFit = rankMatches(items).map((i) => i.view);
    const ranked = [...byFit.filter((t) => t.demoTutor), ...byFit.filter((t) => !t.demoTutor)];
    const best = ranked.find((t) => t.verdict === 'FULL' && t.canAssign);
    if (best) best.recommended = true;
    // Nobody fits: look for a time at which somebody would.
    const times = best || ranked.some((t) => t.verdict === 'FULL') ? [] : await this.freeTimesFor(db, activation.handoverId, resolved.subject, booking.required, checker, ranked);
    return {
      ...base,
      ready: true,
      notReady: null,
      sessions: resolved.required.map((r) => ({ key: r.key, label: r.label })),
      tutors: ranked,
      demoTutorNote: demo && !demoTutorId ? `${demo.tutorName} taught the demo but has no tutor profile. Ask HR to add one.` : null,
      freeTimes: times.map((t) => ({ start: minutesToTime(t.startMinute), tutorProfileId: t.tutorProfileId, tutorName: t.tutorName })),
      startsOn: booking.running ? dayText(booking.startDate) : null,
    };
  }

  private async freeTimesFor(db: PrismaTxClient, handoverId: string | null, subject: SubjectSchedule, required: RequiredSession[], checker: Checker, ranked: TutorView[]): Promise<FreeTime[]> {
    const others = ((await this.storedSchedule(db, handoverId))?.subjects ?? []).filter((s) => s.subjectId !== subject.subjectId);
    const eligible = ranked.filter((t) => t.verdict !== 'NOT_ELIGIBLE').map((t) => checker.tutors.get(t.tutorProfileId)).filter((t): t is TutorRecord => !!t);
    return freeTimes(
      required,
      eligible.map((t) => ({ tutorProfileId: t.tutorProfileId, name: t.name, free: (s) => checker.free(t, s) })),
      (start) => {
        const moved = setAllStarts(subject, minutesToTime(start));
        return others.every((o) => findConflicts([moved, o]).length === 0);
      },
    );
  }

  private async currentAssignment(db: PrismaTxClient, activationId: string, subjectId: string) {
    return db.mentoringTutorAssignment.findFirst({ where: { activationId, subjectId, status: { in: LIVE } } });
  }

  /**
   * Who taught the student's completed demos, one per subject, the latest first. A demo with several subjects keeps its tutors on its
   * sessions; the demo itself carries one tutor and is read when it has no such session.
   */
  async demoTutorsFor(studentId: string, db: PrismaTxClient = this.prisma): Promise<DemoTutorView[]> {
    const [demos, bookings] = await Promise.all([
      db.demo.findMany({ where: { studentId, status: 'COMPLETED' } }),
      db.demoBooking.findMany({ where: { studentId } }),
    ]);
    const sessions = bookings.length ? await db.demoSession.findMany({ where: { bookingId: { in: bookings.map((b) => b.id) }, status: 'COMPLETED' } }) : [];
    const taught = sessions.length ? await db.demoSessionTutorAssignment.findMany({ where: { sessionId: { in: sessions.map((s) => s.id) }, status: 'ACTIVE' } }) : [];
    const found = [
      ...taught.map((a) => {
        const s = sessions.find((x) => x.id === a.sessionId);
        return { subjectId: s?.subjectId, userId: a.tutorId, at: s?.scheduledStart, own: 1 };
      }),
      ...demos.map((d) => ({ subjectId: d.subjectId, userId: d.tutorId, at: d.scheduledAt, own: 0 })),
    ].filter((d): d is { subjectId: string; userId: string; at: Date; own: number } => !!d.subjectId && !!d.userId && !!d.at);
    found.sort((a, b) => b.at.getTime() - a.at.getTime() || b.own - a.own);
    const latest = found.filter((d, i) => found.findIndex((x) => x.subjectId === d.subjectId) === i);
    if (latest.length === 0) return [];
    const employees = await db.employee.findMany({ where: { userId: { in: latest.map((d) => d.userId) } } });
    const profiles = await db.tutorProfile.findMany({ where: { employeeId: { in: employees.map((e) => e.id) } } });
    return latest.map((d) => {
      const e = employees.find((x) => x.userId === d.userId);
      return { subjectId: d.subjectId, tutorProfileId: profiles.find((p) => p.employeeId === e?.id)?.id ?? null, tutorName: e ? `${e.firstName} ${e.lastName}`.trim() : 'Tutor' };
    });
  }

  /** Who coordinates the student's demos, one per subject: the latest demo that is not cancelled, from the moment it is booked. */
  async demoCoordinatorsFor(studentId: string): Promise<DemoCoordinatorView[]> {
    const db = this.prisma as unknown as PrismaTxClient;
    const bookings = (await db.demoBooking.findMany({ where: { studentId } })).filter((b) => b.status !== 'CANCELLED');
    if (bookings.length === 0) return [];
    const sessions = (await db.demoSession.findMany({ where: { bookingId: { in: bookings.map((b) => b.id) } } })).filter((s) => s.status !== 'CANCELLED');
    sessions.sort((a, b) => b.scheduledStart.getTime() - a.scheduledStart.getTime());
    const latest = sessions
      .filter((s, i) => sessions.findIndex((x) => x.subjectId === s.subjectId) === i)
      .map((s) => ({ subjectId: s.subjectId, userId: bookings.find((b) => b.id === s.bookingId)?.coordinatorId }))
      .filter((s): s is { subjectId: string; userId: string } => !!s.userId);
    if (latest.length === 0) return [];
    const employees = await db.employee.findMany({ where: { userId: { in: latest.map((s) => s.userId) } } });
    return latest.flatMap(({ subjectId, userId }) => {
      const e = employees.find((x) => x.userId === userId);
      return e ? [{ subjectId, coordinatorName: `${e.firstName} ${e.lastName}`.trim() }] : [];
    });
  }

  /** The student's tutors for the workspace page. */
  async assignmentsFor(activationId: string): Promise<AssignmentView[]> {
    const db = this.prisma as unknown as PrismaTxClient;
    const rows = await db.mentoringTutorAssignment.findMany({ where: { activationId, status: { in: LIVE } }, orderBy: { assignedAt: 'asc' } });
    return this.assignmentViews(db, rows);
  }

  private async assignmentViews(
    db: PrismaTxClient,
    rows: Array<{ id: string; subjectId: string; status: MentoringTutorAssignmentStatus; tutorProfileId: string; scheduleSnapshot: Prisma.JsonValue; reviewDetail: Prisma.JsonValue | null; assignedAt: Date; meetLink: string | null }>,
  ): Promise<AssignmentView[]> {
    if (rows.length === 0) return [];
    const tutors = await this.loadTutors(db, [...new Set(rows.map((r) => r.tutorProfileId))]);
    return rows.map((r) => {
      const t = tutors.get(r.tutorProfileId);
      const snap = (r.scheduleSnapshot ?? {}) as { subjectName?: string; labels?: string[] };
      return {
        id: r.id,
        subjectId: r.subjectId,
        subjectName: snap.subjectName ?? '',
        status: r.status,
        tutorProfileId: r.tutorProfileId,
        tutorName: t?.name ?? 'Tutor',
        initials: initialsOf(t?.name ?? 'Tutor'),
        photoUrl: t?.photoUrl ?? null,
        subjects: t?.subjectNames ?? [],
        levels: t?.gradeNames ?? [],
        sessions: snap.labels ?? [],
        reviewDetail: r.reviewDetail,
        assignedAt: r.assignedAt,
        meetLink: r.meetLink ?? null,
      };
    });
  }

  // ─── Assigning ─────────────────────────────────────────────────────────────

  private refusal(name: string, match: TutorMatch): string {
    if (match.ineligible) return `${name} cannot be assigned. ${match.ineligible}`;
    const failing = match.sessions.filter((s) => s.status !== 'AVAILABLE').map((s) => `${s.label}: ${s.reason}`);
    return `${name} is not available for every session, so cannot be assigned. ${failing.join(' ')}`;
  }

  private async lockTutor(tx: PrismaTxClient, tutorProfileId: string) {
    await tx.$executeRaw`SELECT 1 FROM tutor_profiles WHERE id = ${tutorProfileId} FOR UPDATE`;
  }

  private async endAssignment(tx: PrismaTxClient, assignmentId: string, userId: string | null, reason: string) {
    await tx.mentoringTutorAssignment.update({
      where: { id: assignmentId },
      data: { status: 'ENDED', currentKey: null, endedAt: new Date(), endedByUserId: userId, endReason: reason },
    });
    await tx.mentoringTutorAssignmentSession.deleteMany({ where: { assignmentId } });
  }

  /**
   * The classes are running and another tutor takes over tomorrow. The earlier assignment keeps its booking up to today, so every class taught
   * so far stays with the tutor who taught it, verified or not. Classes after today, also ones already moved or cancelled, go to the new tutor.
   */
  private async endRunning(tx: PrismaTxClient, assignmentId: string, today: string, userId: string | null, reason: string) {
    await tx.mentoringTutorAssignment.update({
      where: { id: assignmentId },
      data: { status: 'ENDED', currentKey: null, endedAt: new Date(), endedByUserId: userId, endReason: reason, endDate: asDate(today) },
    });
  }

  private async passOnLaterClasses(tx: PrismaTxClient, from: { id: string; activationId: string; subjectId: string; tutorProfileId: string }, toId: string, tutor: TutorRecord, today: string) {
    const after = { gt: asDate(today) as Date };
    const [overrides, sessions] = await Promise.all([
      tx.mentoringTutorAssignmentOverride.findMany({ where: { assignmentId: from.id } }),
      tx.mentoringClassSession.findMany({ where: { assignmentId: from.id, date: after, status: { in: ['SCHEDULED', 'RESCHEDULED', 'CANCELLED'] } } }),
    ]);
    const isLater = (d: Date | null) => !!d && (dayText(d) as string) > today;
    const moved = overrides.filter((o) => (o.kind === 'RESCHEDULED' ? isLater(o.newDate) : isLater(o.date)));
    // A class already moved to a later day keeps that time, so the new tutor must be free then as well.
    const later = moved.filter((o) => o.kind === 'RESCHEDULED' && o.newDate && o.newStartMinute !== null && o.newEndMinute !== null);
    if (later.length > 0) {
      const dates = later.map((o) => dayText(o.newDate) as string).sort();
      const calendars = await loadCalendars(tx, [{ tutorProfileId: tutor.tutorProfileId, userId: tutor.userId, employeeId: tutor.employeeId, windows: tutor.windows }], {
        from: dates[0], to: dates[dates.length - 1], withStudentNames: false, timeZone: process.env.SYSTEM_TIMEZONE ?? 'Asia/Dubai', forSubject: { activationId: from.activationId, subjectId: from.subjectId },
      });
      const calendar = calendars.get(tutor.tutorProfileId);
      for (const o of later) {
        const date = dayText(o.newDate) as string;
        if (calendar && checkWindow(resolveDay(calendar, date), o.newStartMinute as number, o.newEndMinute as number).status !== 'AVAILABLE') {
          throw new ConflictException(`${tutor.name} is not free for the class that was moved to ${describeDate(date)}. Move that class first.`);
        }
      }
    }
    if (moved.length > 0) await tx.mentoringTutorAssignmentOverride.updateMany({ where: { id: { in: moved.map((o) => o.id) } }, data: { assignmentId: toId } });
    // The first date of a class moved away from today or before would otherwise come back for the earlier tutor.
    for (const o of moved.filter((x) => !isLater(x.date))) {
      await tx.mentoringTutorAssignmentOverride.create({ data: { assignmentId: from.id, date: o.date, originalStartMinute: o.originalStartMinute, kind: 'CANCELLED', reason: `Moved to ${describeDate(dayText(o.newDate) as string)}`, createdByUserId: o.createdByUserId } });
    }
    // A later class that was brought forward to today or before stays with the earlier tutor, so the new one must not get it a second time.
    for (const o of overrides.filter((x) => x.kind === 'RESCHEDULED' && isLater(x.date) && !isLater(x.newDate))) {
      await tx.mentoringTutorAssignmentOverride.create({ data: { assignmentId: toId, date: o.date, originalStartMinute: o.originalStartMinute, kind: 'CANCELLED', reason: `Held on ${describeDate(dayText(o.newDate) as string)}`, createdByUserId: o.createdByUserId } });
    }
    if (sessions.length > 0) {
      const ids = sessions.map((s) => s.id);
      await tx.mentoringClassSession.updateMany({ where: { id: { in: ids } }, data: { assignmentId: toId, tutorProfileId: tutor.tutorProfileId, tutorUserId: tutor.userId } });
      // Reminders not sent yet were written to the earlier tutor. The new one gets their own.
      await tx.mentoringReminder.updateMany({ where: { entityType: CLASS_ENTITY, entityId: { in: ids }, status: 'PREPARED' }, data: { status: 'CANCELLED', currentKey: null } });
    }
  }

  /** Exams still to come are evaluated, and conducted when that was the tutor's part, by the new tutor. */
  private async passOnExams(tx: PrismaTxClient, activationId: string, subjectId: string, fromUserId: string, toUserId: string, today: string) {
    const ahead = { activationId, subjectId, tutorUserId: fromUserId, date: { gt: asDate(today) as Date }, conductedAt: null, marksRecordedAt: null };
    await tx.mentoringExam.updateMany({ where: { ...ahead, responsibleType: 'TUTOR', responsibleUserId: fromUserId }, data: { responsibleUserId: toUserId } });
    await tx.mentoringExam.updateMany({ where: ahead, data: { tutorUserId: toUserId } });
  }

  private async tellBothTutors(tx: PrismaTxClient, activation: { id: string; studentId: string }, subjectName: string, earlier: TutorRecord | undefined, next: TutorRecord, startsOn: string, assignmentId: string, actorUserId: string) {
    const student = await tx.student.findUnique({ where: { id: activation.studentId } });
    const name = student ? `${student.firstName} ${student.lastName ?? ''}`.trim() : 'a student';
    const messages: Array<[string | undefined, string]> = [
      [earlier?.userId, `${subjectName} classes for ${name} go to another tutor from ${describeDate(startsOn)}. Please still send the updates for classes you taught.`],
      [next.userId, `You teach ${subjectName} to ${name} from ${describeDate(startsOn)}. Check your timetable.`],
    ];
    for (const [userId, message] of messages) {
      if (!userId || userId === actorUserId) continue;
      await tx.notification.create({
        data: { recipientUserId: userId, type: 'TUTOR_STUDENT_TUTOR_CHANGED', entityType: 'MentoringActivation', entityId: activation.id, action: '/tutor-portal', message, dedupeKey: `tutor-changed:${assignmentId}:${userId}` },
      });
    }
  }

  /** What still stands in the way of an approved timetable, one plain sentence each. Empty when every subject has times, a tutor who fits and no clash. */
  async timetableProblems(db: PrismaTxClient, activation: { id: string; studentId: string; handoverId: string | null }): Promise<string[]> {
    const schedule = await this.storedSchedule(db, activation.handoverId);
    const planned = schedule?.subjects ?? [];
    const [wanted, live] = await Promise.all([
      db.requirement.findMany({ where: { studentId: activation.studentId, removedAt: null }, include: { subject: { select: { name: true } } } }),
      db.mentoringTutorAssignment.findMany({ where: { activationId: activation.id, status: { in: LIVE } } }),
    ]);
    const out: string[] = [];
    const missing = new Map(wanted.filter((r) => r.subjectId && !planned.some((s) => s.subjectId === r.subjectId)).map((r) => [r.subjectId, r.subject?.name ?? 'A subject']));
    for (const name of missing.values()) out.push(`${name}: set the days and times.`);
    if (planned.length === 0 && missing.size === 0) out.push('Set the days and times of a subject.');
    for (const s of planned) {
      const a = live.find((x) => x.subjectId === s.subjectId);
      if (!requiredSessions(s).ok) out.push(`${s.subjectName}: set a time for every class.`);
      else if (!a) out.push(`${s.subjectName}: choose a tutor.`);
      else if (a.status === 'NEEDS_REVIEW') out.push(`${s.subjectName}: the tutor no longer fits. Choose another tutor or time.`);
    }
    for (const c of findConflicts(planned)) out.push(`${conflictMessage(c)}.`);
    return out;
  }

  private async assertNotRunning(tx: PrismaTxClient, activation: { id: string; activatedAt?: Date | null }, subjectId: string, subjectName = 'This subject') {
    if ((await runningSubjectIds(tx, activation)).has(subjectId)) throw new ConflictException(`${subjectName} ${SUBJECT_RUNNING_MESSAGE}`);
  }

  /** A stopped student is back. Their tutors may have taken other classes in the meantime, so each one is checked again. */
  async recheckAfterRestart(tx: PrismaTxClient, activation: { id: string; studentId: string; handoverId: string | null; activatedAt?: Date | null }, userId: string): Promise<void> {
    const schedule = await this.storedSchedule(tx, activation.handoverId);
    const rows = await tx.mentoringTutorAssignment.findMany({ where: { activationId: activation.id, status: { in: LIVE } }, orderBy: { tutorProfileId: 'asc' } });
    for (const a of rows) if (schedule?.subjects.some((s) => s.subjectId === a.subjectId)) await this.reassess(tx, activation, a, schedule, userId, 'STUDENT_RESTARTED');
  }

  private async writeSessions(tx: PrismaTxClient, assignmentId: string, tutorProfileId: string, stored: StoredSession[]) {
    await tx.mentoringTutorAssignmentSession.createMany({
      data: stored.map((s) => ({ assignmentId, tutorProfileId, dayOfWeek: s.dayNumber, frequency: s.frequency, week: s.week, occurrences: s.occurrences, startMinute: s.startMinute, endMinute: s.endMinute })),
    });
  }

  /**
   * Assigns a tutor to a subject. The tutor must teach the subject at the student's level (or have taught the student's demo in it), be active, and be free for
   * every session of the saved schedule. The check runs again here, inside the transaction, with the student's row and
   * the tutor's row locked, whatever the page showed a moment ago.
   */
  async assign(activationId: string, subjectId: string, tutorProfileId: string, userId: string, perms?: ReadonlySet<string>): Promise<AssignmentView> {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await loadLockedActivation(tx, activationId);
      MentoringAllocationService.assertCanManageSubjects(activation, userId, perms);
      assertSubjectsOpen(activation);
      await this.lockTutor(tx, tutorProfileId);

      const resolved = await this.subjectTarget(tx, activation.handoverId, subjectId);
      if (!resolved.ok) throw new ConflictException(resolved.message);
      const tutors = await this.loadTutors(tx, [tutorProfileId]);
      const tutor = tutors.get(tutorProfileId);
      if (!tutor) throw new NotFoundException('Tutor not found');

      const current = await this.currentAssignment(tx, activationId, subjectId);
      const booking = await this.bookingFor(tx, activation, resolved.subject, resolved.required, current);
      const match = (await this.matchTutors(tx, tutors, booking.subject, booking.required, resolved.target, { activationId })).get(tutorProfileId) as TutorMatch;
      if (!match.canAssign) throw new ConflictException(this.refusal(tutor.name, match));

      const core = coreOf(resolved.subject, toStoredSessions(resolved.required));
      if (current && current.tutorProfileId === tutorProfileId && current.status === 'ACTIVE' && stableJson((current.scheduleSnapshot as { core?: unknown })?.core) === stableJson(core)) {
        return (await this.assignmentViews(tx, [current]))[0];
      }
      const endReason = current?.tutorProfileId === tutorProfileId ? 'Re-confirmed after a schedule change' : 'Replaced by another tutor';
      const sameClasses = !!current && stableJson((current.scheduleSnapshot as { core?: unknown })?.core) === stableJson(core);
      if (current && booking.running) await this.endRunning(tx, current.id, booking.today as string, userId, endReason);
      else if (current) await this.endAssignment(tx, current.id, userId, endReason);

      const created = await tx.mentoringTutorAssignment.create({
        data: {
          activationId,
          subjectId,
          tutorProfileId,
          status: 'ACTIVE',
          currentKey: `${activationId}:${subjectId}`,
          scheduleSnapshot: { subjectName: resolved.subject.subjectName, gradeName: resolved.subject.gradeName, core, labels: resolved.required.map((r) => r.label) } as unknown as Prisma.InputJsonValue,
          assignedByUserId: userId,
          startDate: booking.startDate,
          // The link belongs to the subject, so it survives a tutor change or a schedule re-check.
          meetLink: current?.meetLink ?? null,
        },
      });
      await this.writeSessions(tx, created.id, tutorProfileId, toStoredSessions(booking.required));

      const previous = current ? (await this.loadTutors(tx, [current.tutorProfileId])).get(current.tutorProfileId) : undefined;
      if (current && booking.today) {
        if (sameClasses) await this.passOnLaterClasses(tx, current, created.id, tutor, booking.today);
        else if (booking.running) await this.dropOldTimes(tx, current.id, booking.today, userId);
        if (previous?.userId && previous.userId !== tutor.userId) {
          await this.passOnExams(tx, activationId, subjectId, previous.userId, tutor.userId, booking.today);
          await this.tellBothTutors(tx, activation, resolved.subject.subjectName, previous, tutor, dayText(booking.startDate) as string, created.id, userId);
        }
      }

      await this.history.record(tx, {
        activationId,
        type: current ? 'MENTORING_TUTOR_REASSIGNED' : 'MENTORING_TUTOR_ASSIGNED',
        actorUserId: userId,
        reason: current ? `Replaced ${previous?.name ?? 'the earlier tutor'}` : null,
        payload: {
          subjectId,
          subjectName: resolved.subject.subjectName,
          tutorProfileId,
          tutorName: tutor.name,
          previousTutorProfileId: current?.tutorProfileId ?? null,
          previousTutorName: previous?.name ?? null,
          startsOn: booking.running ? dayText(booking.startDate) : null,
          sessions: resolved.required.map((r) => r.label),
        },
      });
      // Changing a tutor changes the Subjects, Tutors & Timetable information: that section, and only that one, returns to Not Verified.
      await reconcileSectionVerifications(tx, activationId, userId);
      return (await this.assignmentViews(tx, [created]))[0];
    });
  }

  /**
   * Saves or clears the Google Meet link of one subject for one student. It lives on the subject's current tutor assignment, so it is part of
   * the subject schedule: every class of the subject shows it and every reminder uses it. Only the assigned Mentor may change it, the change is
   * checked again here, and the old and new link go into the student's history.
   */
  async setMeetLink(activationId: string, subjectId: string, body: unknown, userId: string): Promise<{ subjectId: string; meetLink: string | null }> {
    const checked = checkMeetLink(body);
    if (!checked.ok) throw new BadRequestException(checked.message);
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await loadLockedActivation(tx, activationId);
      MentoringAllocationService.assertAssignedMentor(activation, userId);
      // Unlike choosing a tutor, the link is kept up while classes run, so it is allowed once the student is Active as well as during activation.
      if (!MEET_LINK_STATUSES.has(activation.status)) throw new ConflictException('The Meet link can be changed only while the student is being activated or is Active.');
      const current = await this.currentAssignment(tx, activationId, subjectId);
      if (!current) throw new ConflictException('Choose the tutor for this subject first. The Meet link belongs to the subject\'s tutor assignment.');
      if ((current.meetLink ?? null) === checked.value) return { subjectId, meetLink: checked.value };
      await tx.mentoringTutorAssignment.update({ where: { id: current.id }, data: { meetLink: checked.value } });
      await this.history.record(tx, {
        activationId,
        type: 'MENTORING_SUBJECT_MEET_LINK_SET',
        actorUserId: userId,
        reason: checked.value === null ? 'The Meet link was removed' : null,
        payload: { subjectId, assignmentId: current.id, previousLink: current.meetLink ?? null, newLink: checked.value },
      });
      return { subjectId, meetLink: checked.value };
    });
  }

  /** The Mentor removes the tutor from a subject. The assignment stays in the history. */
  async unassign(activationId: string, subjectId: string, reason: string | null, userId: string, perms?: ReadonlySet<string>): Promise<{ removed: boolean }> {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await loadLockedActivation(tx, activationId);
      MentoringAllocationService.assertCanManageSubjects(activation, userId, perms);
      assertSubjectsOpen(activation);

      const current = await this.currentAssignment(tx, activationId, subjectId);
      if (!current) return { removed: false };
      await this.assertNotRunning(tx, activation, subjectId);
      const tutor = (await this.loadTutors(tx, [current.tutorProfileId])).get(current.tutorProfileId);
      const why = reason?.trim() || 'Removed by the Mentor';
      await this.endAssignment(tx, current.id, userId, why);
      await this.history.record(tx, {
        activationId,
        type: 'MENTORING_TUTOR_REMOVED',
        actorUserId: userId,
        reason: why,
        payload: { subjectId, tutorProfileId: current.tutorProfileId, tutorName: tutor?.name ?? null },
      });
      await reconcileSectionVerifications(tx, activationId, userId);
      return { removed: true };
    });
  }

  // ─── Keeping assignments honest when something changes ─────────────────────

  /**
   * Re-checks one assignment against the student's saved schedule and the tutor's current hours and bookings.
   * A tutor who no longer fits is never dropped silently: the assignment is flagged for review with the sessions that
   * clash, the earlier booking stays in place, and the change goes into the history.
   */
  private async reassess(tx: PrismaTxClient, activation: { id: string; studentId: string; activatedAt?: Date | null }, a: { id: string; activationId: string; subjectId: string; tutorProfileId: string; startDate: Date | null; status: MentoringTutorAssignmentStatus; scheduleSnapshot: Prisma.JsonValue; reviewDetail: Prisma.JsonValue | null; assignedByUserId: string; meetLink: string | null }, schedule: ScheduleValue | null, actorUserId: string | null, trigger: string) {
    const activationId = activation.id;
    await this.lockTutor(tx, a.tutorProfileId);
    const subject = schedule?.subjects.find((s) => s.subjectId === a.subjectId);
    const snap = (a.scheduleSnapshot ?? {}) as { subjectName?: string; core?: unknown };
    const event = (type: string, extra: Record<string, unknown>, reason: string | null = null) =>
      this.history.record(tx, { activationId, type, actorUserId, reason, payload: { subjectId: a.subjectId, subjectName: subject?.subjectName ?? snap.subjectName ?? null, tutorProfileId: a.tutorProfileId, trigger, ...extra } });

    if (!subject) {
      await this.endAssignment(tx, a.id, actorUserId, 'The subject was removed from the schedule');
      await event('MENTORING_TUTOR_REMOVED', {}, 'The subject was removed from the schedule');
      return;
    }

    const flag = async (detail: Record<string, unknown>) => {
      if (a.status === 'NEEDS_REVIEW' && stableJson(a.reviewDetail) === stableJson(detail)) return;
      await tx.mentoringTutorAssignment.update({ where: { id: a.id }, data: { status: 'NEEDS_REVIEW', reviewDetail: detail as Prisma.InputJsonValue } });
      await event('MENTORING_TUTOR_NEEDS_REVIEW', { detail }, 'The tutor no longer fits this schedule');
    };

    const required = requiredSessions(subject);
    if (!required.ok) return flag({ reason: required.message, sessions: [] });

    const tutors = await this.loadTutors(tx, [a.tutorProfileId]);
    const tutor = tutors.get(a.tutorProfileId);
    if (!tutor) return flag({ reason: 'The tutor could not be found.', sessions: [] });
    const target: MatchTarget = { subjectId: subject.subjectId, subjectName: subject.subjectName, gradeId: subject.gradeId, gradeName: subject.gradeName };
    // A schedule with a start date is checked on real dates from now on: what happened before today says nothing about the classes ahead.
    const booking = await this.bookingFor(tx, activation, subject, required.sessions, a);
    const match = (await this.matchTutors(tx, tutors, subject.startDate ? booking.subject : subject, subject.startDate ? booking.required : required.sessions, target, { activationId, ignoreAssignmentId: a.id })).get(a.tutorProfileId) as TutorMatch;

    if (!match.canAssign) {
      return flag({
        reason: match.ineligible ?? 'Some sessions no longer fit the tutor.',
        sessions: match.sessions
          .filter((s) => s.status !== 'AVAILABLE')
          .map((s) => ({ key: s.key, label: s.label, status: s.status, reason: s.reason, ...(s.dates ? { dates: s.dates.filter((d) => d.status !== 'AVAILABLE') } : {}) })),
      });
    }

    const core = coreOf(subject, toStoredSessions(required.sessions));
    const sameClasses = stableJson(snap.core) === stableJson(core);
    if (a.status === 'ACTIVE' && sameClasses) return;
    if (!sameClasses && booking.running) return this.startNewTimes(tx, activation, a, subject, required.sessions, booking, core, tutor, actorUserId);
    if (!sameClasses) {
      await tx.mentoringTutorAssignmentSession.deleteMany({ where: { assignmentId: a.id } });
      await this.writeSessions(tx, a.id, a.tutorProfileId, toStoredSessions(booking.required));
    }
    await tx.mentoringTutorAssignment.update({
      where: { id: a.id },
      data: {
        status: 'ACTIVE',
        reviewDetail: Prisma.JsonNull,
        // An activated student's subject keeps its start unless the schedule itself changed.
        startDate: activation.activatedAt && sameClasses ? a.startDate : booking.startDate,
        scheduleSnapshot: { subjectName: subject.subjectName, gradeName: subject.gradeName, core, labels: required.sessions.map((r) => r.label) } as unknown as Prisma.InputJsonValue,
      },
    });
    await event(a.status === 'NEEDS_REVIEW' ? 'MENTORING_TUTOR_CONFIRMED' : 'MENTORING_TUTOR_SCHEDULE_UPDATED', { sessions: required.sessions.map((r) => r.label) });
  }

  /**
   * The days or times of a subject changed while its classes run, and the same tutor fits the new ones. The booking is split: the earlier one
   * keeps every class up to today, and a new one with the new times starts tomorrow.
   */
  private async startNewTimes(tx: PrismaTxClient, activation: { id: string; studentId: string }, a: { id: string; subjectId: string; tutorProfileId: string; assignedByUserId: string; meetLink: string | null }, subject: SubjectSchedule, required: RequiredSession[], booking: Booking, core: unknown, tutor: TutorRecord, actorUserId: string | null) {
    const today = booking.today as string;
    const startsOn = dayText(booking.startDate) as string;
    await this.endRunning(tx, a.id, today, actorUserId, 'New class times');
    await this.dropOldTimes(tx, a.id, today, actorUserId);
    const created = await tx.mentoringTutorAssignment.create({
      data: {
        activationId: activation.id, subjectId: a.subjectId, tutorProfileId: a.tutorProfileId, status: 'ACTIVE', currentKey: `${activation.id}:${a.subjectId}`,
        scheduleSnapshot: { subjectName: subject.subjectName, gradeName: subject.gradeName, core, labels: required.map((r) => r.label) } as unknown as Prisma.InputJsonValue,
        assignedByUserId: actorUserId ?? a.assignedByUserId, startDate: booking.startDate, meetLink: a.meetLink,
      },
    });
    await this.writeSessions(tx, created.id, a.tutorProfileId, toStoredSessions(booking.required));
    await this.history.record(tx, {
      activationId: activation.id, type: 'MENTORING_TUTOR_SCHEDULE_UPDATED', actorUserId,
      payload: { subjectId: a.subjectId, subjectName: subject.subjectName, tutorProfileId: a.tutorProfileId, trigger: 'SCHEDULE_CHANGED', startsOn, sessions: required.map((r) => r.label) },
    });
    if (!tutor.userId || tutor.userId === actorUserId) return;
    const student = await tx.student.findUnique({ where: { id: activation.studentId } });
    const name = student ? `${student.firstName} ${student.lastName ?? ''}`.trim() : 'a student';
    await tx.notification.create({
      data: { recipientUserId: tutor.userId, type: 'TUTOR_STUDENT_TUTOR_CHANGED', entityType: 'MentoringActivation', entityId: activation.id, action: '/tutor-portal', message: `${subject.subjectName} classes for ${name} have new times from ${describeDate(startsOn)}. Check your timetable.`, dedupeKey: `tutor-times:${created.id}:${tutor.userId}` },
    });
  }

  /**
   * The old times stop after today, so what was arranged for a later class at an old time goes with them. A class of today or before that was
   * moved to a later day is still owed and stays.
   */
  private async dropOldTimes(tx: PrismaTxClient, assignmentId: string, today: string, userId: string | null) {
    const after = { gt: asDate(today) as Date };
    await tx.mentoringTutorAssignmentOverride.updateMany({ where: { assignmentId, kind: 'RESCHEDULED', date: after, newDate: after }, data: { kind: 'CANCELLED', newDate: null, newStartMinute: null, newEndMinute: null } });
    const owed = (await tx.mentoringTutorAssignmentOverride.findMany({ where: { assignmentId, kind: 'RESCHEDULED' } })).map((o) => `${dayText(o.newDate)}~${o.newStartMinute}`);
    const later = (await tx.mentoringClassSession.findMany({ where: { assignmentId, date: after, status: { in: ['SCHEDULED', 'RESCHEDULED'] } } })).filter((s) => !owed.includes(`${dayText(s.date)}~${s.startMinute}`));
    if (later.length === 0) return;
    const ids = later.map((s) => s.id);
    await tx.mentoringClassSession.updateMany({ where: { id: { in: ids } }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledByUserId: userId, cancelReason: 'The class times changed' } });
    await tx.mentoringReminder.updateMany({ where: { entityType: CLASS_ENTITY, entityId: { in: ids }, status: 'PREPARED' }, data: { status: 'CANCELLED', currentKey: null } });
  }

  /** Called inside the transaction that saves a schedule: every tutor of this student is checked against the new one. */
  async revalidateForSchedule(tx: PrismaTxClient, activation: { id: string; studentId: string; handoverId: string | null; activatedAt?: Date | null }, schedule: ScheduleValue | null, userId: string): Promise<void> {
    const rows = await tx.mentoringTutorAssignment.findMany({ where: { activationId: activation.id, status: { in: LIVE } }, orderBy: { tutorProfileId: 'asc' } });
    for (const a of rows) await this.reassess(tx, activation, a, schedule, userId, 'SCHEDULE_CHANGED');
  }

  /** A tutor's working hours changed: every student subject they teach is checked again and flagged if it no longer fits. */
  async revalidateForTutor(tutorProfileId: string, actorUserId: string | null): Promise<number> {
    const rows = await (this.prisma as unknown as PrismaTxClient).mentoringTutorAssignment.findMany({ where: { tutorProfileId, status: { in: LIVE } } });
    let changed = 0;
    for (const row of rows) {
      await this.prisma.$transaction(async (tx: PrismaTxClient) => {
        const activation = await loadLockedActivation(tx, row.activationId);
        const fresh = await tx.mentoringTutorAssignment.findUnique({ where: { id: row.id } });
        if (!fresh || fresh.status === 'ENDED') return;
        const schedule = await this.storedSchedule(tx, activation.handoverId);
        const before = `${fresh.status}:${stableJson(fresh.reviewDetail)}`;
        await this.reassess(tx, activation, fresh, schedule, actorUserId, 'TUTOR_AVAILABILITY_CHANGED');
        const after = await tx.mentoringTutorAssignment.findUnique({ where: { id: row.id } });
        if (after && `${after.status}:${stableJson(after.reviewDetail)}` !== before) changed++;
      });
    }
    return changed;
  }

  @OnEvent('tutor.availability.changed', { async: true })
  async onAvailabilityChanged(event: { tutorProfileId: string | null; actorUserId: string | null }): Promise<void> {
    let ids: string[] = [];
    try {
      // A public holiday has no single tutor: every tutor with a class is checked.
      ids = event.tutorProfileId
        ? [event.tutorProfileId]
        : [...new Set((await (this.prisma as unknown as PrismaTxClient).mentoringTutorAssignment.findMany({ where: { status: { in: LIVE } } })).map((a) => a.tutorProfileId))];
    } catch (error) {
      this.logger.error(`Finding the tutors to re-check after an availability change failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    // One tutor failing must not stop the others from being checked.
    for (const id of ids) {
      try {
        await this.revalidateForTutor(id, event.actorUserId);
      } catch (error) {
        this.logger.error(`Re-checking tutor assignments after an availability change failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}

