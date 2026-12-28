import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../../common/prisma/prisma.service';
import { RbacService } from '../../../common/rbac/rbac.service';
import { MentoringPaymentService } from '../../mentoring/mentoring-payment.service';

import { ClassStatement, StatementClass, heldTime, sortClasses, subjectTotals } from './class-statement';

const READ_ALL = 'finance.student-account.read';
const BUSINESS_TIMEZONE = 'Asia/Dubai';
const day = (d: Date) => d.toISOString().slice(0, 10);
const nameOf = (p: { firstName: string | null; lastName: string | null } | null | undefined) => (p ? [p.firstName, p.lastName].filter(Boolean).join(' ') : '');

/** The UAE day and minute of an instant, for classes stored as moments instead of a day and minutes. */
function uaeClock(at: Date): { date: string; minute: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minute: Number(get('hour')) * 60 + Number(get('minute')) };
}

/**
 * Reads the classes a student took, for the statement given to the parent. The same people who see the student's payments may take it:
 * Finance and Academics for everyone, a Mentor for their own students, and the heads who see the whole Mentoring department.
 */
@Injectable()
export class ClassStatementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbac: RbacService,
    private readonly mentoring: MentoringPaymentService,
  ) {}

  private async assertMaySee(studentId: string, userId: string) {
    const perms = await this.rbac.getPermissionsForUser(userId);
    if (perms.has(READ_ALL)) return;
    if (!(await this.mentoring.maySeePaymentsOf(studentId, userId))) throw new NotFoundException('Student not found');
  }

  /** What the screen shows before the download: the totals, and how many held classes are left out because nobody verified them yet. */
  async summary(studentId: string, range: { from?: string; to?: string }, userId: string, now: Date = new Date()) {
    const s = await this.get(studentId, range, userId, now);
    const activation = await this.prisma.mentoringActivation.findUnique({ where: { studentId }, select: { id: true, status: true, createdAt: true } });
    const held = activation ? (await this.mentoring.heldClasses([activation], now)).get(activation.id) ?? [] : [];
    const waiting = held.filter((c) => !c.verified && (!s.from || c.date >= s.from) && c.date <= s.to).length;
    return { classes: s.classes.length, totalMinutes: s.totalMinutes, waiting };
  }

  async get(studentId: string, range: { from?: string; to?: string }, userId: string, now: Date = new Date()): Promise<ClassStatement> {
    await this.assertMaySee(studentId, userId);
    const from = range.from || null;
    const to = range.to || uaeClock(now).date;
    for (const d of [from, to]) if (d && (Number.isNaN(Date.parse(`${d}T00:00:00Z`)) || day(new Date(`${d}T00:00:00Z`)) !== d)) throw new BadRequestException('Choose a real date.');
    if (from && from > to) throw new BadRequestException('The start date must be on or before the end date.');

    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      select: { firstName: true, lastName: true, businessId: true, currentGrade: true, grade: { select: { name: true } }, lead: { select: { firstName: true, lastName: true } } },
    });
    if (!student) throw new NotFoundException('Student not found');

    const [sessions, older] = await Promise.all([
      this.prisma.mentoringClassSession.findMany({
        where: {
          activation: { studentId },
          status: 'VERIFIED',
          verifiedMinutes: { gt: 0 },
          date: { ...(from ? { gte: new Date(`${from}T00:00:00Z`) } : {}), lte: new Date(`${to}T00:00:00Z`) },
        },
      }),
      // Classes from before Mentoring kept them. They count as used hours too, so the statement has them.
      this.prisma.studentAttendance.findMany({
        where: { studentId, status: { in: ['PRESENT', 'LATE'] }, tutorClassRecord: { status: 'VERIFIED' } },
        include: { tutorClassRecord: { include: { tutor: { select: { employee: { select: { firstName: true, lastName: true } } } } } } },
      }),
    ]);

    const oldRecords = older.flatMap((a) => (a.tutorClassRecord ? [a.tutorClassRecord] : []));
    const [subjects, tutors, mirrored] = await Promise.all([
      this.prisma.subject.findMany({ where: { id: { in: [...new Set(sessions.map((s) => s.subjectId))] } }, select: { id: true, name: true } }),
      this.prisma.user.findMany({ where: { id: { in: [...new Set(sessions.map((s) => s.tutorUserId))] } }, select: { id: true, employee: { select: { firstName: true, lastName: true } } } }),
      this.prisma.mentoringClassSession.findMany({ where: { id: { in: oldRecords.map((r) => r.sessionId) } }, select: { id: true } }),
    ]);

    const classes: StatementClass[] = sessions.map((s) => ({
      date: day(s.date),
      ...heldTime({ ...s, date: day(s.date) }),
      subject: subjects.find((x) => x.id === s.subjectId)?.name ?? 'Class',
      tutor: nameOf(tutors.find((t) => t.id === s.tutorUserId)?.employee) || 'Tutor',
      minutes: s.verifiedMinutes as number,
    }));
    // A record that belongs to a Mentoring class is that same class, so it is not listed twice.
    const skip = new Set(mirrored.map((m) => m.id));
    for (const r of oldRecords) {
      if (skip.has(r.sessionId)) continue;
      const real = r.actualStart && r.actualEnd ? { start: r.actualStart, end: r.actualEnd } : { start: r.scheduledStart, end: r.scheduledEnd };
      const start = uaeClock(real.start);
      if ((from && start.date < from) || start.date > to) continue;
      const minutes = r.workedMinutes ?? Math.round((real.end.getTime() - real.start.getTime()) / 60000);
      if (minutes <= 0) continue;
      classes.push({ date: start.date, startMinute: start.minute, endMinute: uaeClock(real.end).minute, subject: r.rateSubject ?? 'Class', tutor: nameOf(r.tutor.employee) || 'Tutor', minutes });
    }

    const sorted = sortClasses(classes);
    return {
      student: { name: nameOf(student), businessId: student.businessId, grade: student.grade?.name ?? student.currentGrade },
      parentName: nameOf(student.lead) || null,
      from,
      to,
      classes: sorted,
      totalMinutes: sorted.reduce((sum, c) => sum + c.minutes, 0),
      subjects: subjectTotals(sorted),
    };
  }
}
