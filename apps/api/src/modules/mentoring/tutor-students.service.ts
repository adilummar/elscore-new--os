import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';
import { addDays } from '../tutor/tutor-calendar';

import { PlanSnapshot } from './learning-plan';
import { ClassView, MentoringClassService } from './mentoring-class.service';
import { MentoringLearningPlanService } from './mentoring-learning-plan.service';
import { localMomentOf } from './mentoring-sla';

const LIVE_ASSIGNMENT = ['ACTIVE', 'NEEDS_REVIEW'] as const;
/** How far ahead the next class is looked for. Two weeks covers weekly and bi-weekly classes. */
const LOOK_AHEAD_DAYS = 13;
/** The plan versions a Mentor approved. */
const APPROVED_KINDS = new Set(['APPROVED', 'RENEWED']);
const dayOf = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export type TutorStudentStatus = 'ACTIVE' | 'STARTING' | 'PAUSED' | 'STOPPED';

export interface TutorStudentSession {
  dayOfWeek: number;
  frequency: string;
  week: number | null;
  occurrences: string[];
  startMinute: number;
  endMinute: number;
}

export interface TutorNextClass { subjectId: string; subjectName: string; date: string; startMinute: number; endMinute: number }

export interface TutorStudentRow {
  id: string;
  name: string;
  grade: string | null;
  curriculum: string | null;
  status: TutorStudentStatus;
  subjects: Array<{ id: string; name: string }>;
  nextClass: TutorNextClass | null;
}

export interface TutorMonthlyPlan {
  description: string;
  objectives: string;
  topics: string;
  outcomes: string;
  startsOn: string | null;
  endsOn: string | null;
  /** True when the Mentor is changing the plan, so this is the last version they approved. */
  updating: boolean;
}

export interface TutorStudentProfile extends TutorStudentRow {
  language: string | null;
  school: string | null;
  mentorName: string | null;
  reviewDate: string | null;
  subjectDetails: Array<{ id: string; name: string; grade: string | null; startDate: string | null; sessions: TutorStudentSession[]; nextClass: TutorNextClass | null; plan: TutorMonthlyPlan | null }>;
}

const statusOf = (status: string): TutorStudentStatus =>
  status === 'STUDENT_PAUSED' ? 'PAUSED' : status === 'STUDENT_STOPPED' ? 'STOPPED' : status === 'ACTIVATED' ? 'ACTIVE' : 'STARTING';

/**
 * The students a tutor teaches now. Every answer starts from the signed-in user's own live assignments, so another tutor's
 * student is "not found". Only the subjects this tutor teaches are returned: no parent contact, payment, complaint or pause reason.
 */
@Injectable()
export class TutorStudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly classes: MentoringClassService,
    private readonly plans: MentoringLearningPlanService,
  ) {}

  private get db() {
    return this.prisma as unknown as PrismaTxClient;
  }

  async list(userId: string, now: Date = new Date()): Promise<TutorStudentRow[]> {
    return (await this.load(userId, now)).map((s) => s.row);
  }

  async profile(userId: string, activationId: string, now: Date = new Date()): Promise<TutorStudentProfile> {
    const found = (await this.load(userId, now, activationId))[0];
    if (!found) throw new NotFoundException('Student not found');
    const { row, activation, student, assignments, upcoming } = found;
    const [sessions, period, mentor] = await Promise.all([
      this.db.mentoringTutorAssignmentSession.findMany({ where: { assignmentId: { in: assignments.map((a) => a.id) } } }),
      this.plans.period(this.db, activation),
      activation.currentMentorUserId ? this.db.employee.findUnique({ where: { userId: activation.currentMentorUserId } }) : null,
    ]);
    // A draft is the Mentor's unfinished work, so the tutor keeps seeing the last approved version.
    const draft = period.plan?.status === 'DRAFT';
    const approved = draft ? (period.revisions.find((r) => APPROVED_KINDS.has(r.kind))?.snapshot as unknown as PlanSnapshot | undefined) : undefined;
    const planFor = (subjectId: string): TutorMonthlyPlan | null => {
      const fields = draft ? approved?.subjects.find((s) => s.subjectId === subjectId) : period.rows.get(subjectId);
      if (!fields) return null;
      const { description, objectives, topics, outcomes, startsOn, endsOn } = fields;
      return { description, objectives, topics, outcomes, startsOn, endsOn: period.meetingDate ? endsOn : null, updating: draft };
    };
    return {
      ...row,
      language: student.teachingLanguage ?? null,
      school: student.schoolName ?? null,
      mentorName: mentor ? `${mentor.firstName} ${mentor.lastName}`.trim() : null,
      reviewDate: period.meetingDate,
      subjectDetails: row.subjects.map((s) => {
        const own = assignments.filter((a) => a.subjectId === s.id);
        return {
          ...s,
          grade: period.enrolled.find((e) => e.subjectId === s.id)?.gradeName ?? null,
          startDate: dayOf(own[0]?.startDate),
          sessions: sessions
            .filter((x) => own.some((a) => a.id === x.assignmentId))
            .map(({ dayOfWeek, frequency, week, occurrences, startMinute, endMinute }) => ({ dayOfWeek, frequency, week: week ?? null, occurrences, startMinute, endMinute }))
            // Monday first, as in the rest of the app.
            .sort((a, b) => (a.week ?? 0) - (b.week ?? 0) || ((a.dayOfWeek + 6) % 7) - ((b.dayOfWeek + 6) % 7) || a.startMinute - b.startMinute),
          nextClass: nextOf(upcoming.filter((c) => c.subjectId === s.id)),
          plan: planFor(s.id),
        };
      }),
    };
  }

  /** The tutor's live students, or the one asked for, sorted by name. */
  private async load(userId: string, now: Date, activationId?: string) {
    const db = this.db;
    const employee = await db.employee.findUnique({ where: { userId } });
    const tutor = employee ? await db.tutorProfile.findUnique({ where: { employeeId: employee.id } }) : null;
    if (!tutor) throw new NotFoundException('You do not have a tutor profile.');
    const assignments = await db.mentoringTutorAssignment.findMany({ where: { tutorProfileId: tutor.id, status: { in: [...LIVE_ASSIGNMENT] }, ...(activationId ? { activationId } : {}) } });
    if (assignments.length === 0) return [];
    const activations = (await db.mentoringActivation.findMany({ where: { id: { in: [...new Set(assignments.map((a) => a.activationId))] } } })).filter((a) => a.status !== 'CANCELLED');
    const timeZone = process.env.SYSTEM_TIMEZONE ?? 'Asia/Dubai';
    const today = localMomentOf(now, timeZone).date;
    const [students, subjects, classes] = await Promise.all([
      db.student.findMany({ where: { id: { in: activations.map((a) => a.studentId) } } }),
      db.subject.findMany({ where: { id: { in: [...new Set(assignments.map((a) => a.subjectId))] } } }),
      this.classes.tutorClasses(userId, today, addDays(today, LOOK_AHEAD_DAYS), now),
    ]);
    const ids = (pick: (s: (typeof students)[number]) => string | null) => students.map(pick).filter((i): i is string => !!i);
    const [grades, curricula] = await Promise.all([
      db.grade.findMany({ where: { id: { in: ids((s) => s.gradeId) } } }),
      db.curriculum.findMany({ where: { id: { in: ids((s) => s.curriculumId) } } }),
    ]);
    const minute = localMomentOf(now, timeZone).minutes;
    const ahead = classes.filter((c) => c.status !== 'CANCELLED' && (c.date > today || (c.date === today && c.endMinute > minute)));

    return activations
      .flatMap((activation) => {
        const student = students.find((s) => s.id === activation.studentId);
        if (!student) return [];
        const own = assignments.filter((a) => a.activationId === activation.id);
        const upcoming = ahead.filter((c) => c.activationId === activation.id);
        const row: TutorStudentRow = {
          id: activation.id,
          name: `${student.firstName} ${student.lastName ?? ''}`.trim(),
          grade: grades.find((g) => g.id === student.gradeId)?.name ?? student.currentGrade ?? null,
          curriculum: curricula.find((c) => c.id === student.curriculumId)?.name ?? null,
          status: statusOf(activation.status),
          subjects: [...new Set(own.map((a) => a.subjectId))].map((id) => ({ id, name: subjects.find((s) => s.id === id)?.name ?? 'Subject' })).sort((a, b) => a.name.localeCompare(b.name)),
          nextClass: nextOf(upcoming),
        };
        return [{ row, activation, student, assignments: own, upcoming }];
      })
      .sort((a, b) => a.row.name.localeCompare(b.row.name));
  }
}

function nextOf(classes: readonly ClassView[]): TutorNextClass | null {
  const c = [...classes].sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute)[0];
  return c ? { subjectId: c.subjectId, subjectName: c.subjectName, date: c.date, startMinute: c.startMinute, endMinute: c.endMinute } : null;
}
