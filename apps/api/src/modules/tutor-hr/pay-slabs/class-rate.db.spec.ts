import { ConfigService } from '@nestjs/config';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { DirectoryService } from '../../finance/receivables/directory.service';
import { TutorPaymentsService } from '../../finance/tutor-payments/tutor-payments.service';
import { TutorPayableService } from '../../payroll/tutor-payable.service';

import { ClassRateService } from './class-rate.service';
import { PAY_SLAB_GRADE_CODES } from './pay-slab.constants';
import { PaySlabService } from './pay-slab.service';
import { TutorSlabAssignmentService } from './tutor-slab-assignment.service';

/**
 * Classes without a rate against a real database. Skipped unless PAY_SLAB_DB_URL points at a throwaway database
 * (see tutor-slab-assignment.db.spec.ts).
 */
const url = process.env.PAY_SLAB_DB_URL;
const safe = !!url && /\/[a-z_]*_slab_(scratch|empty)\b/.test(url);
const maybe = safe ? describe : describe.skip;

maybe('Classes without a rate against a real database', () => {
  jest.setTimeout(60000);

  let prisma: PrismaService;
  let rates: ClassRateService;
  let payables: TutorPayableService;
  let statements: TutorPaymentsService;
  let actorId: string;
  let tutorId: string;
  let studentId: string;
  let slabs: PaySlabService;
  let assignments: TutorSlabAssignmentService;
  let profileId: string;
  let month: string; // YYYY-MM on the database clock
  const run = Date.now().toString(36);
  let seq = 0;

  const newClass = async (over: object = {}) => {
    const n = `${run}-${++seq}`;
    const start = new Date(`${month}-10T08:00:00Z`);
    const end = new Date(start.getTime() + 90 * 60_000);
    const record = await prisma.tutorClassRecord.create({
      data: {
        businessId: `TCR-R${n}`, sessionId: `SES-R${n}`, tutorId, status: 'VERIFIED', isPayrollReady: true,
        scheduledStart: start, scheduledEnd: end, workedMinutes: 90, submittedAt: end, ...over,
      },
    });
    await prisma.studentAttendance.create({ data: { businessId: `STA-R${n}`, sessionId: `SES-R${n}`, studentId, status: 'PRESENT', markedByUserId: actorId, tutorClassRecId: record.id } });
    return record.id;
  };
  const item = async (id: string) => (await rates.list()).items.find((i) => i.id === id);
  const grade = async (code: string) => prisma.student.update({ where: { id: studentId }, data: { gradeId: (await prisma.grade.findUniqueOrThrow({ where: { code } })).id } });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const audit = new AuditService(prisma);
    const ids = new IdGeneratorService(prisma);
    rates = new ClassRateService(prisma, audit);
    slabs = new PaySlabService(prisma, audit);
    assignments = new TutorSlabAssignmentService(prisma, audit);
    payables = new TutorPayableService(prisma, audit, ids, new ConfigService({ crm: { businessTimezone: 'Asia/Dubai' } }), {} as never);
    statements = new TutorPaymentsService(prisma, ids, audit, {} as never, new DirectoryService(prisma));
    actorId = (await prisma.user.findFirstOrThrow({ select: { id: true } })).id;
    month = (await assignments.currentMonth()).toISOString().slice(0, 7);
    const department = await prisma.department.findFirstOrThrow();
    const user = await prisma.user.create({ data: { email: `rate-${run}@test.local`, passwordHash: 'x' } });
    const employee = await prisma.employee.create({ data: { businessId: `EMP-R${run}`, userId: user.id, departmentId: department.id, firstName: 'Rate', lastName: run } });
    tutorId = user.id;
    profileId = (await prisma.tutorProfile.create({ data: { employeeId: employee.id, tutorCode: `TUT-R${run}` } })).id;
    const lead = await prisma.lead.create({
      data: { businessId: `LED-R${run}`, firstName: 'Parent', primaryPhone: `+971${Date.now()}`, source: 'GOOGLE', creationChannel: 'SALES_HEAD', createdByUserId: actorId, assignedToUserId: actorId },
    });
    studentId = (await prisma.student.create({ data: { businessId: `STU-R${run}`, leadId: lead.id, firstName: 'Rate', lastName: 'Student' } })).id;
  });
  afterAll(() => prisma.$disconnect());

  it('explains each reason, fixes the class, and both pay paths then give the same amount', async () => {
    const id = await newClass();
    expect(await item(id)).toMatchObject({ ready: false, reason: 'NO_SLAB', studentName: 'Rate Student' });

    const slab = await slabs.create(
      { name: `Rates ${run}`, currency: 'INR', rates: PAY_SLAB_GRADE_CODES.map((gradeCode) => ({ gradeCode, rate: gradeCode === 'GRADE_9' ? 140.5 : gradeCode === 'A_LEVEL' ? 200 : 130 })) },
      actorId,
    );
    await assignments.assign(profileId, { slabId: slab.id, reason: 'First slab' }, actorId);
    expect(await item(id)).toMatchObject({ ready: false, reason: 'NO_GRADE' });
    await prisma.grade.create({ data: { code: `X_${run}`, name: 'Other', sortOrder: 99 } });
    await grade(`X_${run}`);
    expect(await item(id)).toMatchObject({ ready: false, reason: 'GRADE_NOT_IN_SLAB', grade: 'Other' });
    expect(await rates.recalculate([id], actorId)).toMatchObject({ updated: 0, stillWithout: [{ id }] });

    await grade('GRADE_9');
    expect(await item(id)).toMatchObject({ ready: true });
    expect(await rates.recalculate([id], actorId)).toEqual({ updated: 1, stillWithout: [], skipped: 0 });
    const saved = await prisma.tutorClassRecord.findUniqueOrThrow({ where: { id } });
    expect([saved.appliedRate?.toFixed(2), saved.currency, saved.rateGrade, saved.rateSlabId]).toEqual(['140.50', 'INR', 'Grade 9', slab.id]);
    expect(await prisma.auditEvent.count({ where: { entityId: id, action: 'CLASS_RATE_RECALCULATED' } })).toBe(1);

    // A later grade change never alters a priced class.
    await grade('GRADE_8');
    expect(await rates.recalculate([id], actorId)).toEqual({ updated: 0, stillWithout: [], skipped: 1 });

    const finance = (await statements.preview(month)).find((s) => s.tutorUserId === tutorId);
    expect(finance).toMatchObject({ currency: 'INR', estimatedAmount: '210.75' });
    await grade(`X_${run}`);
    const unpriced = await newClass();
    const draft = await payables.createDraftRun({ periodStart: `${month}-01`, periodEnd: `${month}-28` }, actorId);
    try {
      expect(draft.classesWithoutRate).toBeGreaterThanOrEqual(1);
      const mine = draft.items.filter((i) => i.tutorId === tutorId);
      expect(mine.map((i) => [i.classRecordId, i.amount.toFixed(2), i.currency])).toEqual([[id, '210.75', 'INR']]);
      const inr = draft.items.filter((i) => i.currency === 'INR').reduce((sum, i) => sum + Number(i.amount), 0).toFixed(2);
      expect((await payables.getRuns()).find((r) => r.id === draft.id)?.totals).toContainEqual({ currency: 'INR', amount: inr });
      expect(await item(unpriced)).toMatchObject({ reason: 'GRADE_NOT_IN_SLAB' });
    } finally {
      await payables.cancelDraftRun(draft.id, actorId);
    }
  });

  it('prices A Level, and keeps the grade from the day of verification when the student has moved up', async () => {
    await grade('A_LEVEL');
    const now = await newClass();
    const nine = await prisma.grade.findUniqueOrThrow({ where: { code: 'GRADE_9' } });
    const before = await newClass({ rateGradeId: nine.id, rateGrade: nine.name });
    expect(await item(before)).toMatchObject({ ready: true, grade: 'Grade 9' });
    expect(await rates.recalculate([now, before], actorId)).toMatchObject({ updated: 2 });
    const rate = async (id: string) => (await prisma.tutorClassRecord.findUniqueOrThrow({ where: { id } })).appliedRate?.toFixed(2);
    expect([await rate(now), await rate(before)]).toEqual(['200.00', '140.50']);
  });

  it('prices a class of an earlier month once HR starts the first slab in that month', async () => {
    const n = `late-${run}`;
    const department = await prisma.department.findFirstOrThrow();
    const user = await prisma.user.create({ data: { email: `${n}@test.local`, passwordHash: 'x' } });
    const employee = await prisma.employee.create({ data: { businessId: `EMP-${n}`, userId: user.id, departmentId: department.id, firstName: 'Late', lastName: run } });
    const profile = await prisma.tutorProfile.create({ data: { employeeId: employee.id, tutorCode: `TUT-${n}` } });
    await grade('GRADE_9');
    const earlier = new Date(`${month}-01T08:00:00Z`);
    earlier.setUTCMonth(earlier.getUTCMonth() - 2);
    const id = await newClass({ tutorId: user.id, scheduledStart: earlier, scheduledEnd: new Date(earlier.getTime() + 60 * 60_000) });
    expect(await item(id)).toMatchObject({ ready: false, reason: 'NO_SLAB' });
    const slab = (await slabs.list()).find((s) => s.name === `Rates ${run}`)!;
    await assignments.assign(profile.id, { slabId: slab.id, reason: 'Entered late', fromMonth: earlier.toISOString().slice(0, 7) }, actorId);
    expect(await rates.recalculate([id], actorId)).toMatchObject({ updated: 1 });
    expect((await prisma.tutorClassRecord.findUniqueOrThrow({ where: { id } })).appliedRate?.toFixed(2)).toBe('140.50');
  });

  it('leaves a class alone once its Finance statement is finalized, but not while the statement is open', async () => {
    await grade('GRADE_8');
    const id = await newClass();
    const statement = await prisma.tutorPaymentStatement.create({ data: { businessId: `TPS-R${run}`, tutorUserId: tutorId, period: month, currency: 'AED', preparedBy: actorId } });
    await prisma.tutorPaymentLine.create({ data: { statementId: statement.id, classRecordId: id, classDate: new Date(), hours: 1.5, amount: 0, issue: 'NO_RATE' } });
    expect(await item(id)).toMatchObject({ ready: true });
    await prisma.$executeRaw`UPDATE tutor_payment_statements SET status = 'CANCELLED' WHERE id = ${statement.id}`;
    expect(await item(id)).toBeUndefined();
    expect(await rates.recalculate([id], actorId)).toMatchObject({ updated: 0, skipped: 1 });
  });
});
