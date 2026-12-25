import { Injectable } from '@nestjs/common';
import { PayrollRunStatus, Prisma, SessionCancellationReason, TutorClassRecordStatus, TutorStatementStatus } from '@prisma/client';
import { formatInTimeZone } from 'date-fns-tz';

import { AuditService } from '../../../common/audit/audit.service';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';
import { BUSINESS_TIMEZONE } from '../../../common/time/business-time';
import { NO_RATE_LABELS, TutorClassRate, rateColumns, resolveTutorClassRate, studentGradeId } from '../../../common/tutor-pay/tutor-class-rate';

const PAGE = 100;

/**
 * Verified classes that cannot be paid because they have no rate. A class already in an HR payable run, or on a Finance
 * statement that is finalized, is left alone. A class on an open Finance statement counts as zero there until it has a
 * rate, so it can still be fixed; Finance then refreshes the statement.
 */
export const CLASSES_WITHOUT_RATE: Prisma.TutorClassRecordWhereInput = {
  status: TutorClassRecordStatus.VERIFIED,
  isPayrollReady: true,
  cancellation: SessionCancellationReason.NOT_CANCELLED,
  OR: [{ appliedRate: null }, { appliedRate: { lte: 0 } }],
  payableItems: { none: { payableRun: { status: { in: [PayrollRunStatus.DRAFT, PayrollRunStatus.FINALIZED] } } } },
  paymentLines: {
    none: { active: true, statement: { status: { notIn: [TutorStatementStatus.PENDING_REVIEW, TutorStatementStatus.RETURNED] } } },
  },
};

type ClassRecord = Prisma.TutorClassRecordGetPayload<object>;

@Injectable()
export class ClassRateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The oldest classes without a rate, each with the reason as things stand now. */
  async list() {
    const [total, records] = await Promise.all([
      this.prisma.tutorClassRecord.count({ where: CLASSES_WITHOUT_RATE }),
      this.prisma.tutorClassRecord.findMany({ where: CLASSES_WITHOUT_RATE, orderBy: [{ scheduledStart: 'asc' }, { id: 'asc' }], take: PAGE }),
    ]);
    const tutors = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(records.map((r) => r.tutorId))] } },
      select: { id: true, email: true, employee: { select: { firstName: true, lastName: true, tutorProfile: { select: { id: true, tutorCode: true } } } } },
    });

    const items = [];
    for (const r of records) {
      const tutor = tutors.find((t) => t.id === r.tutorId);
      const { rate, classDate, students } = await this.lookUp(this.prisma, r);
      items.push({
        id: r.id,
        businessId: r.businessId,
        classDate,
        tutorProfileId: tutor?.employee?.tutorProfile?.id ?? null,
        tutorCode: tutor?.employee?.tutorProfile?.tutorCode ?? null,
        tutorName: [tutor?.employee?.firstName, tutor?.employee?.lastName].filter(Boolean).join(' ') || tutor?.email || 'Unknown tutor',
        studentName: students.join(', ') || null,
        subject: r.rateSubject,
        grade: rate.gradeName,
        workedMinutes: r.workedMinutes,
        /** A rate exists now, so Recalculate will fix this class. */
        ready: rate.found,
        reason: rate.found ? null : rate.reason,
        reasonText: rate.found ? 'Rate available' : NO_RATE_LABELS[rate.reason],
      });
    }
    return { total, items };
  }

  /** Looks the rate up again, at the grade saved when the class was verified, and saves it. A class that got a rate or entered a payment meanwhile is not touched. */
  async recalculate(classRecordIds: string[], actorUserId: string) {
    let updated = 0;
    const stillWithout: Array<{ id: string; businessId: string; reason: string }> = [];
    for (const id of classRecordIds) {
      await this.prisma.$transaction(async (tx: PrismaTxClient) => {
        const record = await tx.tutorClassRecord.findFirst({ where: { AND: [{ id }, CLASSES_WITHOUT_RATE] } });
        if (!record) return;
        const { rate } = await this.lookUp(tx, record);
        if (!rate.found) {
          stillWithout.push({ id, businessId: record.businessId, reason: NO_RATE_LABELS[rate.reason] });
          return;
        }
        const saved = await tx.tutorClassRecord.updateMany({ where: { AND: [{ id }, CLASSES_WITHOUT_RATE] }, data: rateColumns(rate) });
        if (saved.count === 0) return;
        await this.audit.recordInTx(tx, {
          entityType: 'TutorClassRecord',
          entityId: id,
          action: 'CLASS_RATE_RECALCULATED',
          actorUserId,
          oldValue: { appliedRate: record.appliedRate?.toString() ?? null, currency: record.currency },
          newValue: rateColumns(rate),
        });
        updated++;
      });
    }
    return { updated, stillWithout, skipped: classRecordIds.length - updated - stillWithout.length };
  }

  private async lookUp(db: PrismaTxClient, r: ClassRecord): Promise<{ rate: TutorClassRate; classDate: string; students: string[] }> {
    const profile = await db.tutorProfile.findFirst({ where: { employee: { userId: r.tutorId } }, select: { id: true } });
    const session = await db.mentoringClassSession.findUnique({
      where: { id: r.sessionId },
      include: { activation: { select: { studentId: true, handoverId: true } } },
    });
    let classDate: string;
    let gradeId: string | null;
    let studentIds: string[];
    if (session) {
      classDate = session.date.toISOString().slice(0, 10);
      studentIds = [session.activation.studentId];
      gradeId = await studentGradeId(db, { ...session.activation, subjectId: session.subjectId });
    } else {
      classDate = formatInTimeZone(r.scheduledStart, BUSINESS_TIMEZONE, 'yyyy-MM-dd');
      studentIds = (await db.studentAttendance.findMany({ where: { tutorClassRecId: r.id }, select: { studentId: true } })).map((s) => s.studentId);
      const grades = new Set<string | null>();
      for (const studentId of studentIds) grades.add(await studentGradeId(db, { studentId }));
      gradeId = grades.size === 1 ? [...grades][0] : null;
    }
    // The grade when the class was verified wins: the student may have moved up since.
    gradeId = r.rateGradeId ?? gradeId;
    const names = await db.student.findMany({ where: { id: { in: studentIds } }, select: { firstName: true, lastName: true } });
    const rate: TutorClassRate = profile
      ? await resolveTutorClassRate(db, { tutorProfileId: profile.id, classDate, startsAt: r.scheduledStart, gradeId })
      : { found: false, reason: 'NO_SLAB', gradeId: null, gradeName: null };
    return { rate, classDate, students: names.map((s) => `${s.firstName} ${s.lastName ?? ''}`.trim()) };
  }
}
