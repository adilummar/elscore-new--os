/**
 * Students taught without a bill, against a REAL PostgreSQL database.
 * Skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts for how to run).
 */
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../../common/prisma/prisma.service';
import { MentoringAccessService } from '../../mentoring/mentoring-access.service';
import { MentoringClassService } from '../../mentoring/mentoring-class.service';
import { MentoringHistoryService } from '../../mentoring/mentoring-history.service';
import { MentoringPaymentService } from '../../mentoring/mentoring-payment.service';
import { MentoringReminderService } from '../../mentoring/mentoring-reminder.service';
import { MentoringSlaService } from '../../mentoring/mentoring-sla.service';
import { MentoringTutorService } from '../../mentoring/mentoring-tutor.service';
import { PricingService } from '../../pricing/pricing.service';

import { ClassesWithoutBillService, classesBeyond, nextStep, uncoveredMinutes } from './classes-without-bill.service';
import { DirectoryService } from './directory.service';
import { StudentAccountsService } from './student-accounts.service';

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);

describe('hours waiting for a bill', () => {
  it('says what is missing, and never asks to send a quotation Finance already has', () => {
    expect(nextStep(null, 'SALES')).toBe('There is no quotation and no bill. Sales needs to send a quotation to Finance.');
    expect(nextStep({ number: 'Q1', sentToFinance: false }, 'ACADEMICS')).toBe('Quotation Q1 was made, but there is no bill. The Mentor needs to send it to Finance.');
    expect(nextStep({ number: 'Q1', sentToFinance: true }, 'SALES')).toBe('Finance already has quotation Q1, but there is no bill. Sales needs to make the bill.');
  });

  it('finds the classes after the billed hours ran out, oldest first', () => {
    const c = (date: string, minutes: number) => ({ date, minutes });
    expect(classesBeyond([c('2026-12-03', 60), c('2026-12-01', 60), c('2026-12-02', 60)], 90).map((x) => x.date)).toEqual(['2026-12-02', '2026-12-03']);
    expect(classesBeyond([c('2026-12-01', 60)], 60)).toEqual([]);
  });

  it('takes off the hours marked as needing no bill, and forgives only rounding', () => {
    expect(uncoveredMinutes([{ minutes: 60 }, { minutes: 80 }], 0)).toBe(140);
    expect(uncoveredMinutes([{ minutes: 80 }], 1.33)).toBe(0);
    expect(uncoveredMinutes([{ minutes: 80 }, { minutes: 60 }], 1.33)).toBeCloseTo(60.2);
    expect(uncoveredMinutes([], 0)).toBe(0);
  });
});

describeDb('Classes without a bill (real database)', () => {
  let prisma: PrismaService;
  let service: ClassesWithoutBillService;
  let ref: { subjectId: string; curriculumId: string; gradeId: string; tutorProfileId: string };
  let admin: string;
  let finance: string;
  let head: string;
  let sales: string;
  let mentor: string;

  const run = Date.now().toString(36) + 'n';
  const perms: Record<string, string[]> = {};
  const recordInTx = jest.fn();
  let seq = 0;

  const newUser = async (label: string, codes: string[] = []) => {
    const u = await prisma.user.create({ data: { email: `${label}-${run}@it.test`, passwordHash: 'x', status: 'ACTIVE' } });
    perms[u.id] = codes;
    if (codes.length) {
      const role = await prisma.role.create({ data: { code: `NB_${run}_${++seq}`, name: `NB ${seq}` } });
      for (const code of codes) {
        const p = await prisma.permission.upsert({ where: { code }, create: { code, resource: `it_${code}`, action: 'it' }, update: {} });
        await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: p.id } });
      }
      await prisma.userRole.create({ data: { userId: u.id, roleId: role.id } });
    }
    return u.id;
  };

  const newStudent = async (label: string, status: 'ACTIVATED' | 'CANCELLED' = 'ACTIVATED') => {
    const lead = await prisma.lead.create({
      data: { businessId: `LED-${run}-${++seq}`, firstName: 'Parent', lastName: label, primaryPhone: `+971${Date.now()}${seq}`, source: 'GOOGLE', creationChannel: 'SALES_HEAD', createdByUserId: admin, assignedToUserId: sales },
    });
    const student = await prisma.student.create({ data: { businessId: `STU-${run}-${seq}`, leadId: lead.id, firstName: label, lastName: 'Test' } });
    await prisma.requirement.create({ data: { businessId: `REQ-${run}-${seq}`, studentId: student.id, subjectId: ref.subjectId, curriculumId: ref.curriculumId, gradeId: ref.gradeId, monthlyHours: 8 } });
    const handover = await prisma.enrollmentHandover.create({ data: { leadId: lead.id, studentId: student.id, sourceSnapshot: {}, transferredFields: [], missingFields: [], triggeredByUserId: admin } });
    const activation = await prisma.mentoringActivation.create({
      data: { leadId: lead.id, studentId: student.id, handoverId: handover.id, status, currentMentorUserId: mentor, createdAt: new Date(Date.now() - 60 * DAY) },
    });
    // An ended assignment: only the classes stored below exist.
    const assignment = await prisma.mentoringTutorAssignment.create({
      data: { activationId: activation.id, subjectId: ref.subjectId, tutorProfileId: ref.tutorProfileId, scheduleSnapshot: {}, assignedByUserId: admin },
    });
    const held = (day: string, state: 'VERIFIED' | 'SCHEDULED' | 'AWAITING_MENTOR_VERIFICATION' | 'NOT_CONDUCTED' | 'CANCELLED') =>
      prisma.mentoringClassSession.create({
        data: {
          activationId: activation.id, assignmentId: assignment.id, subjectId: ref.subjectId, tutorProfileId: ref.tutorProfileId, tutorUserId: admin,
          originalDate: new Date(day), originalStartMinute: 600, date: new Date(day), startMinute: 600, endMinute: 660, status: state,
          ...(state === 'VERIFIED' ? { verifiedMinutes: 60, verifiedAt: new Date(`${day}T12:00:00Z`), verifiedByUserId: admin } : {}),
          ...(state === 'NOT_CONDUCTED' ? { conducted: false, notConductedReason: 'Holiday' } : {}),
          ...(state === 'CANCELLED' ? { cancelledAt: new Date(), cancelledByUserId: admin, cancelReason: 'Holiday' } : {}),
        },
      });
    return { ...student, leadId: lead.id, activationId: activation.id, held };
  };

  const newBill = (studentId: string, over: object = {}) =>
    prisma.invoice.create({
      data: { businessId: `INV-${run}-${++seq}`, studentId, status: 'ISSUED', subtotal: 100, total: 100, amountPaid: 0, outstanding: 100, currency: 'AED', sourceDepartment: 'SALES', billType: 'NEW_SALE', createdBy: admin, ...over },
    });

  const rowOf = async (studentId: string) => (await service.list(finance)).rows.find((r) => r.student.id === studentId);
  const alerts = (studentId: string) => prisma.notification.findMany({ where: { entityId: studentId, type: 'CLASSES_WITHOUT_BILL' } });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const audit = { recordInTx, record: jest.fn() } as never;
    const rbac = { getPermissionsForUser: (id: string) => Promise.resolve(new Set(perms[id] ?? [])) } as never;
    const access = new MentoringAccessService(rbac);
    const history = new MentoringHistoryService(audit);
    const sla = new MentoringSlaService(prisma, access);
    const classes = new MentoringClassService(prisma, access, history, sla, new MentoringReminderService(prisma), {} as never, new MentoringTutorService(prisma, history));
    service = new ClassesWithoutBillService(prisma, audit, rbac, new DirectoryService(prisma), new MentoringPaymentService(prisma, access, classes, sla), new PricingService(prisma, audit), new StudentAccountsService(prisma, audit, new DirectoryService(prisma), rbac));

    admin = await newUser('admin');
    sales = await newUser('sales', ['finance.receivable.work']);
    mentor = await newUser('mentor', ['finance.receivable.work']);
    finance = await newUser('finance', ['finance.receivable.read', 'finance.receivable.unbilled', 'finance.hours-alert.receive']);
    head = await newUser('saleshead', ['finance.bill.read.sales', 'finance.receivable.unbilled']);

    const subject = await prisma.subject.create({ data: { code: `NB_${run}`, name: `Maths ${run}` } });
    const curriculum = await prisma.curriculum.create({ data: { code: `NB_${run}`, name: `Board ${run}` } });
    const grade = await prisma.grade.create({ data: { code: `NB_${run}`, name: `Grade ${run}`, sortOrder: 9 } });
    const departmentId = (await prisma.department.upsert({ where: { code: 'RECV_IT' }, create: { code: 'RECV_IT', name: 'Receivables test' }, update: {} })).id;
    const employee = await prisma.employee.create({ data: { businessId: `EMP-${run}`, userId: await newUser('tutor'), departmentId, firstName: 'Tutor', lastName: 'Test' } });
    ref = { subjectId: subject.id, curriculumId: curriculum.id, gradeId: grade.id, tutorProfileId: (await prisma.tutorProfile.create({ data: { employeeId: employee.id } })).id };
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('lists a student with classes and no bill, counting classes nobody verified yet but not cancelled ones', async () => {
    const s = await newStudent('Taught');
    await s.held(ago(9), 'VERIFIED');
    await s.held(ago(5), 'AWAITING_MENTOR_VERIFICATION'); // held, and the Mentor has not verified it
    await s.held(ago(4), 'NOT_CONDUCTED');
    await s.held(ago(3), 'CANCELLED');
    await s.held(ago(-5), 'SCHEDULED'); // still to come
    expect(await rowOf(s.id)).toMatchObject({
      firstClass: ago(9), lastClass: ago(5), classes: 2, verifiedClasses: 1, hours: '2.00',
      responsible: 'SALES', quotation: null, estimate: null, recorded: null, parentName: 'Parent Taught',
    });
  });

  it('leaves out a student with no class held yet, and one whose activation was cancelled before a verified class', async () => {
    const waiting = await newStudent('NotStarted');
    await waiting.held(ago(-2), 'SCHEDULED');
    const cancelled = await newStudent('Cancelled', 'CANCELLED');
    await cancelled.held(ago(5), 'AWAITING_MENTOR_VERIFICATION');
    expect(await rowOf(waiting.id)).toBeUndefined();
    expect(await rowOf(cancelled.id)).toBeUndefined();
  });

  it('drops the student once a bill is made, and brings them back when that bill is cancelled', async () => {
    const s = await newStudent('Billed');
    await s.held(ago(6), 'VERIFIED');
    const bill = await newBill(s.id, { sourceDepartment: 'ACADEMICS', hoursPurchased: 8 });
    expect(await rowOf(s.id)).toBeUndefined();
    // A bill that says no hours, such as a registration fee, covers no classes.
    await prisma.invoice.update({ where: { id: bill.id }, data: { hoursPurchased: null } });
    expect(await rowOf(s.id)).toMatchObject({ why: 'OVER_BILL', billedHours: '0.00', hours: '1.00' });
    await prisma.invoice.update({ where: { id: bill.id }, data: { status: 'VOIDED' } });
    expect(await rowOf(s.id)).toMatchObject({ responsible: 'ACADEMICS' });
  });

  it('estimates from the quotation first, then the price list', async () => {
    const s = await newStudent('Priced');
    await s.held(ago(6), 'VERIFIED');
    await s.held(ago(5), 'VERIFIED');
    await prisma.pricingSlab.create({ data: { businessId: `PRS-${run}`, curriculumId: ref.curriculumId, gradeFrom: 9, gradeTo: 9, hourlyRate: 20 } });
    expect((await rowOf(s.id))?.estimate).toEqual({ amount: '40.00', currency: 'AED', source: 'PRICE_LIST' });
    await prisma.quotation.create({
      data: {
        quotationNumber: `QUO-${run}`, studentId: s.id, leadId: s.leadId, quotationDate: new Date(), status: 'GENERATED', normalMonthlyTotal: 120, totalAmountDue: 120, createdBy: admin,
        parentName: 'Parent', parentPhone: '0', studentName: 'Priced', curriculumName: 'Board', gradeName: 'Grade',
        lineItems: { create: [{ subjectId: ref.subjectId, subjectName: 'Maths', curriculumName: 'Board', gradeName: 'Grade', pricingSource: 'SLAB', monthlyHours: 8, originalHourlyRate: 15, normalMonthlyAmount: 120 }] },
      },
    });
    expect(await rowOf(s.id)).toMatchObject({ estimate: { amount: '30.00', source: 'QUOTATION' }, quotation: { number: `QUO-${run}`, sentToFinance: false } });
  });

  it('lets Finance decide no bill is needed, with a reason, until another class is held', async () => {
    const s = await newStudent('Gift');
    await s.held(ago(8), 'VERIFIED');
    await s.held(ago(7), 'AWAITING_MENTOR_VERIFICATION');
    await expect(service.noBillNeeded(s.id, '  ', finance)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.noBillNeeded(s.id, 'Mine', head)).rejects.toBeInstanceOf(ForbiddenException);
    const both = await Promise.allSettled([service.noBillNeeded(s.id, 'Free classes', finance), service.noBillNeeded(s.id, 'Free classes', finance)]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.hourException.findMany({ where: { studentId: s.id } })).toHaveLength(1);
    expect(recordInTx).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'NO_BILL_NEEDED', entityId: s.id, reason: 'Free classes' }));
    expect(await rowOf(s.id)).toBeUndefined();
    await expect(service.noBillNeeded(s.id, 'Again', finance)).rejects.toBeInstanceOf(NotFoundException);
    await s.held(ago(2), 'VERIFIED');
    expect(await rowOf(s.id)).toMatchObject({ hours: '1.00', classes: 3 });
  });

  it('tells Finance, the counsellor, their head and the Mentor once, each with a page they can open', async () => {
    const s = await newStudent('Alert');
    await s.held(ago(3), 'VERIFIED');
    await service.alertAll();
    await service.alertAll();
    const sent = (await alerts(s.id)).filter((n) => [finance, sales, head, mentor].includes(n.recipientUserId));
    expect(Object.fromEntries(sent.map((n) => [n.recipientUserId, n.action]))).toEqual({
      [finance]: '/finance/receivables?kind=NOT_BILLED',
      [sales]: `/leads/${s.leadId}`,
      [head]: `/leads/${s.leadId}`,
      [mentor]: `/mentoring/students/${s.activationId}?tab=payment`,
    });
    expect(sent).toHaveLength(4);
    await service.noBillNeeded(s.id, 'Trial', finance);
    await s.held(ago(1), 'VERIFIED');
    await service.alertAll();
    expect((await alerts(s.id)).filter((n) => n.recipientUserId === finance)).toHaveLength(2);
  });

  it('lists a student with a bill only for the hours over it, and never in both lists', async () => {
    const s = await newStudent('Over');
    await newBill(s.id, { hoursPurchased: 2, total: 130, lineItems: { create: [{ description: 'Registration', type: 'REGISTRATION_FEE', quantity: 1, unitAmount: 30, totalAmount: 30 }] } });
    await s.held(ago(9), 'VERIFIED');
    await s.held(ago(8), 'VERIFIED');
    expect(await rowOf(s.id)).toBeUndefined(); // all inside the bill, paid or not
    await s.held(ago(7), 'VERIFIED');
    await s.held(ago(6), 'AWAITING_MENTOR_VERIFICATION');
    const rows = (await service.list(finance)).rows.filter((r) => r.student.id === s.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      why: 'OVER_BILL', billedHours: '2.00', takenHours: '4.00', hours: '2.00', classes: 2, verifiedClasses: 1, firstClass: ago(7), lastClass: ago(6),
      responsible: 'ACADEMICS', canClear: false, estimate: { amount: '100.00', currency: 'AED', source: 'BILL' },
    });

    // Extra hours are forgiven by those who already decide hour exceptions, not by Finance.
    await expect(service.noBillNeeded(s.id, 'Gift', finance)).rejects.toBeInstanceOf(ForbiddenException);
    const decider = await newUser('decider', ['finance.receivable.read', 'finance.receivable.unbilled', 'finance.hours-exception.create']);
    expect(await service.noBillNeeded(s.id, 'Gift', decider)).toEqual({ hours: '2.00' });
    expect(await rowOf(s.id)).toBeUndefined();
    await s.held(ago(5), 'VERIFIED');
    expect(await rowOf(s.id)).toMatchObject({ hours: '1.00', classes: 1 });
    await newBill(s.id, { hoursPurchased: 1, billType: 'ADDITIONAL_HOURS' });
    expect(await rowOf(s.id)).toBeUndefined();
  });

  it('shows Sales and the Mentor their own students only, and a head their department', async () => {
    const s = await newStudent('Mine');
    await s.held(ago(3), 'VERIFIED');
    const sees = async (id: string) => (await service.list(id)).rows.some((r) => r.student.id === s.id);
    const stranger = await newUser('stranger', ['finance.receivable.work']);
    const heads = ['finance.receivable.work', 'finance.receivable.assign'];
    const salesHead = await newUser('sh', [...heads, 'finance.bill.read.sales']);
    const academicHead = await newUser('ah', [...heads, 'finance.bill.read.academics']);
    expect(await Promise.all([finance, sales, mentor, salesHead, stranger, academicHead].map(sees))).toEqual([true, true, true, true, false, false]);
    await expect(service.list(admin)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.noBillNeeded(s.id, 'Mine', mentor)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
