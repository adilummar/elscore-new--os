/**
 * Receivables and Student Accounts integration tests against a REAL PostgreSQL database.
 * Skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts for how to run).
 * Audit is stubbed (audit rows reference users); permissions for the scoped checks come from a lookup
 * table, while alert and department recipients are found through real role and permission rows.
 */
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';

import { DirectoryService } from './directory.service';
import { ReceivablesService } from './receivables.service';
import { StudentAccountsService } from './student-accounts.service';

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Receivables and Student Accounts (real database)', () => {
  let prisma: PrismaService;
  let recv: ReceivablesService;
  let accounts: StudentAccountsService;

  const run = Date.now().toString(36) + 'r';
  const perms: Record<string, string[]> = {};
  let finance: string;
  let worker: string;
  let outsider: string;
  let nobody: string;
  let head: string;
  let alertee: string;
  let admin: string;
  let seq = 0;

  const newUser = async (label: string, p: string[]) => {
    const u = await prisma.user.create({ data: { email: `${label}-${run}@it.test`, passwordHash: 'x', status: 'ACTIVE' } });
    perms[u.id] = p;
    return u.id;
  };

  /** A real role carrying one permission, granted to a user, so recipients are found the production way. */
  const grantViaRole = async (userId: string, code: string, resource: string, action: string) => {
    const permission = await prisma.permission.upsert({ where: { code }, create: { code, resource, action }, update: {} });
    const role = await prisma.role.create({ data: { code: `IT_${run}_${++seq}`, name: `IT ${seq}` } });
    await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
    await prisma.userRole.create({ data: { userId, roleId: role.id } });
  };

  const newStudent = async (label: string) => {
    const lead = await prisma.lead.create({
      data: { businessId: `LED-${run}-${++seq}`, firstName: 'Parent', lastName: label, primaryPhone: `+971${Date.now()}${seq}`, source: 'GOOGLE', creationChannel: 'SALES_HEAD', createdByUserId: admin },
    });
    return prisma.student.create({ data: { businessId: `STU-${run}-${seq}`, leadId: lead.id, firstName: label, lastName: 'Test' } });
  };

  const newBill = (studentId: string, over: Partial<Prisma.InvoiceUncheckedCreateInput> = {}) =>
    prisma.invoice.create({
      data: {
        businessId: `INV-${run}-${++seq}`,
        studentId,
        status: 'ISSUED',
        subtotal: 1000,
        total: 1000,
        amountPaid: 0,
        outstanding: 1000,
        currency: 'AED',
        sourceDepartment: 'SALES',
        billType: 'NEW_SALE',
        productName: 'Package',
        dueDate: new Date('2099-01-01'),
        createdBy: admin,
        ...over,
      },
    });

  const classWith = async (studentId: string, minutes: number, opts: { status?: 'VERIFIED' | 'SUBMITTED'; attendance?: 'PRESENT' | 'LATE' | 'ABSENT' } = {}) => {
    const n = ++seq;
    const start = new Date('2026-11-10T10:00:00Z');
    const record = await prisma.tutorClassRecord.create({
      data: {
        businessId: `TCR-${run}-${n}`,
        sessionId: `SES-${run}-${n}`,
        tutorId: admin,
        status: opts.status ?? 'VERIFIED',
        scheduledStart: start,
        scheduledEnd: new Date(start.getTime() + minutes * 60_000),
        workedMinutes: minutes,
      },
    });
    await prisma.studentAttendance.create({
      data: { businessId: `STA-${run}-${n}`, sessionId: record.sessionId, studentId, tutorClassRecId: record.id, status: opts.attendance ?? 'PRESENT', markedByUserId: admin },
    });
  };

  const alertsFor = (studentId: string) => prisma.notification.findMany({ where: { recipientUserId: alertee, entityId: studentId }, orderBy: { createdAt: 'asc' } });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const audit = { recordInTx: jest.fn(), record: jest.fn() } as never;
    const rbac = { getPermissionsForUser: (id: string) => Promise.resolve(new Set(perms[id] ?? [])) } as never;
    const ids = new IdGeneratorService(prisma);
    const directory = new DirectoryService(prisma);
    recv = new ReceivablesService(prisma, ids, audit, rbac, directory);
    accounts = new StudentAccountsService(prisma, audit, directory, rbac);

    admin = await newUser('admin', []);
    finance = await newUser('finance', ['finance.receivable.read', 'finance.receivable.assign', 'finance.receivable.unbilled', 'finance.student-account.read']);
    worker = await newUser('worker', ['finance.receivable.work']);
    outsider = await newUser('outsider', ['finance.receivable.work']);
    nobody = await newUser('nobody', []);
    head = await newUser('head', []);
    alertee = await newUser('alertee', []);
    await grantViaRole(head, 'finance.bill.read.sales', 'finance_bill', 'read.sales');
    await grantViaRole(alertee, 'finance.hours-alert.receive', 'finance_hours_alert', 'receive');
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('billed outstanding', () => {
    it('lists only bills with a balance, marks overdue ones with days late, and totals by currency', async () => {
      const student = await newStudent('Overdue');
      const late = await newBill(student.id, { dueDate: new Date(Date.now() - 10 * 86_400_000), outstanding: 700, amountPaid: 300, status: 'PARTIALLY_PAID' });
      const paid = await newBill(student.id, { status: 'PAID', outstanding: 0, amountPaid: 1000 });
      const cancelled = await newBill(student.id, { status: 'VOIDED' });

      const page = await recv.list({ search: student.businessId, pageSize: 50 }, finance);
      const ids = page.data.map((i) => i.id);
      expect(ids).toContain(late.id);
      expect(ids).not.toContain(paid.id);
      expect(ids).not.toContain(cancelled.id);

      const item = page.data.find((i) => i.id === late.id);
      expect(item?.status).toBe('OVERDUE');
      expect(item?.amountOwed).toBe('700.00');
      expect(item?.daysOverdue).toBeGreaterThanOrEqual(10);
      expect(page.totals.find((t) => t.currency === 'AED')?.overdue).not.toBe('0.00');
    });

    it('filters by billing month, due date and parent name, and shows bill date, month, collected and follow-up status', async () => {
      const student = await newStudent('Filters');
      const parentName = `Guardian${run}`;
      await prisma.lead.update({ where: { id: student.leadId }, data: { lastName: parentName } });
      const dec = await newBill(student.id, {
        billingMonth: new Date('2026-12-01'),
        dueDate: new Date('2026-12-10'),
        amountPaid: 250,
        outstanding: 750,
        status: 'PARTIALLY_PAID',
        issuedAt: new Date('2026-11-28T09:00:00Z'),
      });
      const jan = await newBill(student.id, { billingMonth: new Date('2027-01-01'), dueDate: new Date('2027-01-10') });
      const unbilled = await recv.createUnbilled({ studentId: student.id, amount: '90', currency: 'AED', reason: 'Extra class', responsibleDepartment: 'SALES' }, finance);

      // Parent name alone finds the student's items, billed and unbilled.
      const byParent = await recv.list({ search: parentName, pageSize: 50 }, finance);
      expect(byParent.data.map((i) => i.id).sort()).toEqual([dec.id, jan.id, unbilled.id].sort());
      // A full name matches across first and last name.
      expect((await recv.list({ search: `parent ${parentName}` }, finance)).data).toHaveLength(3);

      const month = await recv.list({ search: student.businessId, billingMonth: '2026-12' }, finance);
      expect(month.data.map((i) => i.id)).toEqual([dec.id]);

      // A due-date range leaves unbilled amounts out, like a status filter does.
      const dueJan = await recv.list({ search: student.businessId, dueFrom: '2027-01-01', dueTo: '2027-01-31' }, finance);
      expect(dueJan.data.map((i) => i.id)).toEqual([jan.id]);
      const dueBy = await recv.list({ search: student.businessId, dueTo: '2026-12-10' }, finance);
      expect(dueBy.data.map((i) => i.id)).toEqual([dec.id]);

      const item = month.data[0];
      expect(item.billDate?.toISOString()).toBe('2026-11-28T09:00:00.000Z');
      expect(item.billingMonth?.toISOString().slice(0, 10)).toBe('2026-12-01');
      expect(item.collected).toBe('250.00');
      expect(item.followUpStatus).toBe('NOT_CONTACTED');

      await recv.recordContact('UNBILLED', unbilled.id, { outcome: 'PROMISED_TO_PAY', notes: 'Pays Friday' }, finance);
      const after = await recv.list({ search: student.businessId, kind: 'UNBILLED' }, finance);
      expect(after.data[0].followUpStatus).toBe('PROMISED_TO_PAY');
      expect(after.data[0].lastContact?.notes).toBe('Pays Friday');
      expect(after.data[0].collected).toBeNull();
    });
  });

  describe('assignment and follow-up', () => {
    it('shows an item to a worker only once it is assigned to them, and lets only the assignee log contact', async () => {
      const student = await newStudent('Assigned');
      const bill = await newBill(student.id);

      expect((await recv.list({ search: student.businessId }, worker)).data).toHaveLength(0);
      await expect(recv.get('BILLED', bill.id, worker)).rejects.toBeInstanceOf(NotFoundException);

      await recv.assign('BILLED', bill.id, { userId: worker, note: 'Please call the parent' }, finance);
      const mine = await recv.list({ search: student.businessId }, worker);
      expect(mine.data).toHaveLength(1);
      expect(mine.data[0].assignedTo?.userId).toBe(worker);
      expect(await prisma.notification.count({ where: { recipientUserId: worker, entityId: bill.id, type: 'COLLECTION_ASSIGNED' } })).toBe(1);

      await expect(recv.recordContact('BILLED', bill.id, { outcome: 'NO_ANSWER' }, outsider)).rejects.toBeInstanceOf(NotFoundException);
      const detail = await recv.recordContact('BILLED', bill.id, { outcome: 'PROMISED_TO_PAY', notes: 'Will pay Friday', nextFollowUpDate: '2099-01-05' }, worker);
      expect(detail.item.lastContact?.outcome).toBe('PROMISED_TO_PAY');
      expect(detail.item.nextFollowUpDate?.toISOString().slice(0, 10)).toBe('2099-01-05');
      expect(detail.log.map((l) => l.type)).toEqual(['CONTACT', 'ASSIGNMENT']);

      // Reassigning moves it away from the first person
      const other = await newUser('worker2', ['finance.receivable.work']);
      await recv.assign('BILLED', bill.id, { userId: other }, finance);
      expect((await recv.list({ search: student.businessId }, worker)).data).toHaveLength(0);
      expect((await recv.list({ search: student.businessId }, other)).data).toHaveLength(1);
      expect((await recv.list({ search: student.businessId, assignedTo: 'unassigned' }, finance)).data).toHaveLength(0);
    });

    it('needs a person or a department, and a department assignment notifies that department head', async () => {
      const student = await newStudent('Dept');
      const bill = await newBill(student.id);
      await expect(recv.assign('BILLED', bill.id, {}, finance)).rejects.toBeInstanceOf(BadRequestException);
      await recv.assign('BILLED', bill.id, { department: 'SALES' }, finance);
      expect(await prisma.notification.count({ where: { recipientUserId: head, entityId: bill.id, type: 'COLLECTION_DEPARTMENT_ASSIGNED' } })).toBe(1);
    });

    describe('department heads', () => {
      const HEAD = ['finance.receivable.work', 'finance.receivable.assign', 'finance.receivable.unbilled'];
      let sales: string;
      let sales2: string;
      let academics: string;
      let seller: string;
      beforeAll(async () => {
        sales = await newUser('saleshead', [...HEAD, 'finance.bill.read.sales']);
        sales2 = await newUser('saleshead2', [...HEAD, 'finance.bill.read.sales']);
        academics = await newUser('achead', [...HEAD, 'finance.bill.read.academics']);
        seller = await newUser('seller', ['finance.receivable.work']);
      });
      const seen = async (businessId: string, userId: string) => (await recv.list({ search: businessId }, userId)).data.map((i) => i.id);

      it('see what Finance gives their department, hand it to someone and keep following it', async () => {
        const student = await newStudent('DeptSees');
        // A bill made by Academics: Sales has nothing to do with it until Finance asks them.
        const bill = await newBill(student.id, { sourceDepartment: 'ACADEMICS' });
        expect(await seen(student.businessId, sales)).toEqual([]);
        await expect(recv.assign('BILLED', bill.id, { userId: seller }, sales)).rejects.toBeInstanceOf(NotFoundException);

        await recv.assign('BILLED', bill.id, { department: 'SALES' }, finance);
        expect(await seen(student.businessId, sales)).toEqual([bill.id]);
        expect(await seen(student.businessId, academics)).toEqual([bill.id]);
        expect(await seen(student.businessId, seller)).toEqual([]);

        // Used to save and then answer "Receivable not found".
        const detail = await recv.assign('BILLED', bill.id, { userId: seller }, sales);
        expect(detail.item.assignedTo).toMatchObject({ userId: seller, department: 'SALES' });
        expect(await seen(student.businessId, seller)).toEqual([bill.id]);
        expect(await seen(student.businessId, sales2)).toEqual([bill.id]);
        expect((await recv.list({ search: student.businessId, assignedTo: 'me' }, sales)).data).toEqual([]);

        // Finance takes it away from Sales.
        await recv.assign('BILLED', bill.id, { department: 'ACADEMICS' }, finance);
        expect(await seen(student.businessId, sales)).toEqual([]);
        expect(await seen(student.businessId, seller)).toEqual([]);
        expect(await seen(student.businessId, academics)).toEqual([bill.id]);
      });

      it('open the unbilled amount they recorded, and cannot close one they cannot see', async () => {
        const student = await newStudent('HeadUnbilled');
        const dto = { studentId: student.id, amount: '80', currency: 'AED' as const, reason: 'Extra class', responsibleDepartment: 'SALES' as const };
        const mine = await recv.createUnbilled(dto, sales);
        expect((await recv.get('UNBILLED', mine.id, sales)).item.id).toBe(mine.id);
        await expect(recv.closeUnbilled(mine.id, { reason: 'Mistake' }, academics)).rejects.toBeInstanceOf(NotFoundException);
        const salesBill = await newBill(student.id);
        await newBill(student.id, { sourceDepartment: 'ACADEMICS' });
        await newBill(student.id, { currency: 'INR' });
        expect((await recv.get('UNBILLED', mine.id, sales)).bills.map((b) => b.id)).toEqual([salesBill.id]);
        expect((await recv.closeUnbilled(mine.id, { reason: 'Billed', billId: salesBill.id }, sales)).status).toBe('BILLED');
      });
    });

    it('shows Sales and the Mentor the bills of their own students, with the hours billed, paid and pending', async () => {
      const [seller, mentor, other] = await Promise.all(['hrs-seller', 'hrs-mentor', 'hrs-other'].map((l) => newUser(l, ['finance.receivable.work'])));
      const student = await newStudent('OwnHours');
      await prisma.lead.update({ where: { id: student.leadId }, data: { assignedToUserId: seller } });
      const handover = await prisma.enrollmentHandover.create({ data: { leadId: student.leadId, studentId: student.id, sourceSnapshot: {}, transferredFields: [], missingFields: [], triggeredByUserId: admin } });
      await prisma.mentoringActivation.create({ data: { leadId: student.leadId, studentId: student.id, handoverId: handover.id, status: 'ACTIVATED', currentMentorUserId: mentor } });
      const bill = await newBill(student.id, { hoursPurchased: 30, total: 1500, amountPaid: 500, outstanding: 1000, status: 'PARTIALLY_PAID' });
      for (const who of [seller, mentor]) {
        const page = await recv.list({ search: student.businessId }, who);
        expect(page.data[0]).toMatchObject({ id: bill.id, hours: { billed: '30.00', paid: '10.00', pending: '20.00' } });
        expect(page.totals[0].pendingHours).toBe('20.00');
        expect((await recv.get('BILLED', bill.id, who)).item.id).toBe(bill.id);
      }
      await recv.recordContact('BILLED', bill.id, { outcome: 'NO_ANSWER' }, mentor);
      expect((await recv.list({ search: student.businessId }, other)).data).toEqual([]);
      await expect(recv.recordContact('BILLED', bill.id, { outcome: 'NO_ANSWER' }, other)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('tells both the person and the department head when both are chosen, each once', async () => {
      const student = await newStudent('Both');
      const bill = await newBill(student.id);
      const told = (recipientUserId: string) => prisma.notification.count({ where: { recipientUserId, entityId: bill.id } });
      await recv.assign('BILLED', bill.id, { userId: worker, department: 'SALES' }, finance);
      expect([await told(worker), await told(head)]).toEqual([1, 1]);
    });

    it('offers and accepts only people who can open receivables', async () => {
      const department = await prisma.department.create({ data: { code: `IT_${run}`, name: `IT ${run}` } });
      const named = async (label: string, code: string) => {
        const id = await newUser(label, [code]);
        await prisma.employee.create({ data: { businessId: `EMP-${run}-${++seq}`, userId: id, firstName: `Pick${run}`, lastName: label, departmentId: department.id } });
        await grantViaRole(id, code, code.split('.').slice(0, 2).join('_'), code.split('.').slice(2).join('.'));
        return id;
      };
      const can = await named('can', 'finance.receivable.work');
      const cannot = await named('cannot', 'finance.expense.read');
      expect((await recv.searchAssignees(`Pick${run}`)).map((u) => u.id)).toEqual([can]);
      const bill = await newBill((await newStudent('Pick')).id);
      await expect(recv.assign('BILLED', bill.id, { userId: cannot }, finance)).rejects.toThrow(/cannot open receivables/);
    });

    it('keeps the follow-up log append-only at the database level', async () => {
      const student = await newStudent('Log');
      const bill = await newBill(student.id);
      await recv.recordContact('BILLED', bill.id, { outcome: 'OTHER' }, finance);
      const row = await prisma.collectionFollowUp.findFirstOrThrow({ where: { invoiceId: bill.id } });
      await expect(prisma.collectionFollowUp.update({ where: { id: row.id }, data: { notes: 'rewritten' } })).rejects.toThrow(/append-only/);
      await expect(prisma.collectionFollowUp.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
    });
  });

  describe('unbilled outstanding', () => {
    it('is recorded with a reason and department, listed separately, and leaves the list when billed or closed', async () => {
      const student = await newStudent('Unbilled');
      const created = await recv.createUnbilled({ studentId: student.id, amount: '450.00', currency: 'AED', reason: 'Extra classes taken in November', responsibleDepartment: 'ACADEMICS', assignedUserId: worker }, finance);

      const listed = await recv.list({ search: student.businessId, kind: 'UNBILLED' }, finance);
      expect(listed.data).toHaveLength(1);
      expect(listed.data[0]).toMatchObject({ kind: 'UNBILLED', status: 'UNBILLED', amountOwed: '450.00', department: 'ACADEMICS' });
      expect(listed.data[0].assignedTo?.userId).toBe(worker);
      expect(listed.totals.find((t) => t.currency === 'AED')?.unbilled).toBe('450.00');

      // A bill for someone else cannot be linked
      const strangerBill = await newBill((await newStudent('Stranger')).id);
      await expect(recv.closeUnbilled(created.id, { reason: 'Now billed', billId: strangerBill.id }, finance)).rejects.toBeInstanceOf(BadRequestException);

      const ownBill = await newBill(student.id);
      const closed = await recv.closeUnbilled(created.id, { reason: 'Billed in INV', billId: ownBill.id }, finance);
      expect(closed.status).toBe('BILLED');
      expect((await recv.list({ search: student.businessId, kind: 'UNBILLED' }, finance)).data).toHaveLength(0);
      await expect(recv.closeUnbilled(created.id, { reason: 'again' }, finance)).rejects.toThrow(/already closed/);
    });

    it('is not visible to a user with no receivable permission', async () => {
      await expect(recv.list({}, nobody)).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('student hours', () => {
    it('counts hours bought on bills against verified present or late classes only', async () => {
      const student = await newStudent('Hours');
      await newBill(student.id, { hoursPurchased: 10 });
      await classWith(student.id, 120); // 2h counted
      await classWith(student.id, 60, { attendance: 'LATE' }); // 1h counted
      await classWith(student.id, 60, { attendance: 'ABSENT' }); // not counted
      await classWith(student.id, 60, { status: 'SUBMITTED' }); // not verified, not counted

      const account = await accounts.get(student.id, finance);
      expect(account.hours).toMatchObject({ purchased: '10.00', consumed: '3.00', remaining: '7.00', state: 'POSITIVE', additionalBill: 'NOT_REQUIRED' });
      expect(await alertsFor(student.id)).toHaveLength(0);
    });

    it('counts Mentoring classes the Mentor verified, once each, alongside regular classes', async () => {
      const student = await newStudent('Mentoring');
      await newBill(student.id, { hoursPurchased: 10 });
      await classWith(student.id, 60); // a regular class: 1h

      // A Mentoring student: classes are verified by the Mentor, with no attendance rows.
      const handover = await prisma.enrollmentHandover.create({
        data: { leadId: student.leadId, studentId: student.id, sourceSnapshot: {}, transferredFields: [], missingFields: [], triggeredByUserId: admin },
      });
      const activation = await prisma.mentoringActivation.create({ data: { leadId: student.leadId, studentId: student.id, handoverId: handover.id } });
      const subject = await prisma.subject.create({ data: { code: `MATH_${run}_${++seq}`, name: `Maths ${run} ${seq}` } });
      const departmentId = (await prisma.department.upsert({ where: { code: 'RECV_IT' }, create: { code: 'RECV_IT', name: 'Receivables test' }, update: {} })).id;
      const tutorUser = await newUser('mentoring-tutor', []);
      const employee = await prisma.employee.create({ data: { businessId: `EMP-${run}-${++seq}`, userId: tutorUser, departmentId, firstName: 'Tutor', lastName: 'Test' } });
      const tutorProfileId = (await prisma.tutorProfile.create({ data: { employeeId: employee.id } })).id;
      const assignment = await prisma.mentoringTutorAssignment.create({
        data: { activationId: activation.id, subjectId: subject.id, tutorProfileId, scheduleSnapshot: {}, assignedByUserId: admin },
      });
      const session = (day: string, status: 'VERIFIED' | 'SCHEDULED', verifiedMinutes: number | null) =>
        prisma.mentoringClassSession.create({
          data: {
            activationId: activation.id, assignmentId: assignment.id, subjectId: subject.id, tutorProfileId, tutorUserId: admin,
            originalDate: new Date(day), originalStartMinute: 600, date: new Date(day), startMinute: 600, endMinute: 690, status, verifiedMinutes,
            ...(status === 'VERIFIED' ? { verifiedAt: new Date(`${day}T12:00:00Z`), verifiedByUserId: admin } : {}),
          },
        });
      const recordFor = (sessionId: string, minutes: number) =>
        prisma.tutorClassRecord.create({
          data: { businessId: `TCR-${run}-${++seq}`, sessionId, tutorId: admin, status: 'VERIFIED', scheduledStart: new Date('2026-11-11T10:00:00Z'), scheduledEnd: new Date(Date.parse('2026-11-11T10:00:00Z') + minutes * 60_000), workedMinutes: minutes },
        });

      // As in real use: the Mentor's verification makes a class record for tutor pay, and no attendance.
      const verified = await session('2026-11-11', 'VERIFIED', 90); // 1.5h counted
      await recordFor(verified.id, 90);
      await session('2026-11-12', 'VERIFIED', 0); // pay cancelled by the Mentor: nothing used
      await session('2026-11-13', 'SCHEDULED', null); // not held yet: not counted

      // Even if a Mentoring class also had an attendance row, it is counted once, from the Mentor's minutes.
      const both = await session('2026-11-14', 'VERIFIED', 60); // 1h counted once
      const bothRecord = await recordFor(both.id, 60);
      await prisma.studentAttendance.create({ data: { businessId: `STA-${run}-${++seq}`, sessionId: both.id, studentId: student.id, tutorClassRecId: bothRecord.id, status: 'PRESENT', markedByUserId: admin } });

      // 1h regular + 1.5h + 1h Mentoring. Before the fix this showed 2h (the Mentoring classes were missed).
      const account = await accounts.get(student.id, finance);
      expect(account.hours).toMatchObject({ purchased: '10.00', consumed: '3.50', remaining: '6.50' });
    });

    it('shows a Mentor only their own students and sends them their students\' hour alerts', async () => {
      const mentor = await newUser('own-mentor', ['finance.student-account.read.own']);
      const otherMentor = await newUser('other-mentor', ['finance.student-account.read.own']);
      const nobody = await newUser('no-accounts', []);
      const student = await newStudent('OwnMentor');
      await newBill(student.id, { hoursPurchased: 1 });
      const handover = await prisma.enrollmentHandover.create({
        data: { leadId: student.leadId, studentId: student.id, sourceSnapshot: {}, transferredFields: [], missingFields: [], triggeredByUserId: admin },
      });
      await prisma.mentoringActivation.create({ data: { leadId: student.leadId, studentId: student.id, handoverId: handover.id, currentMentorUserId: mentor } });

      expect((await accounts.list({ search: student.businessId }, mentor)).data.map((r) => r.id)).toEqual([student.id]);
      expect((await accounts.list({ search: student.businessId }, otherMentor)).data).toHaveLength(0);
      await expect(accounts.get(student.id, otherMentor)).rejects.toThrow(/not found/i);
      await expect(accounts.list({}, nobody)).rejects.toThrow(/cannot see student accounts/);

      await classWith(student.id, 60); // all hours used
      await accounts.get(student.id, mentor);
      const mentorAlerts = await prisma.notification.findMany({ where: { recipientUserId: mentor, entityId: student.id } });
      expect(mentorAlerts.map((n) => n.type)).toEqual(['STUDENT_HOURS_ZERO']);
      expect(await prisma.notification.count({ where: { recipientUserId: otherMentor, entityId: student.id } })).toBe(0);
    });

    it('alerts once when hours hit zero, then again for negative and missing bill, never repeatedly', async () => {
      const student = await newStudent('Alerts');
      await newBill(student.id, { hoursPurchased: 4 });
      await classWith(student.id, 120);
      await accounts.get(student.id, finance);
      expect((await alertsFor(student.id)).map((n) => n.type)).toEqual([]);

      await classWith(student.id, 120); // exactly 4h used
      await accounts.get(student.id, finance);
      await accounts.get(student.id, finance); // opening it again must not alert again
      expect((await alertsFor(student.id)).map((n) => n.type)).toEqual(['STUDENT_HOURS_ZERO']);

      await classWith(student.id, 90); // 5.5h used, 1.5h over
      const over = await accounts.get(student.id, finance);
      expect(over.hours).toMatchObject({ remaining: '-1.50', state: 'NEGATIVE', uncovered: '1.50', additionalBill: 'BILL_MISSING' });
      await accounts.get(student.id, finance);
      expect((await alertsFor(student.id)).map((n) => n.type).sort()).toEqual(['STUDENT_HOURS_MISSING_BILL', 'STUDENT_HOURS_NEGATIVE', 'STUDENT_HOURS_ZERO']);
    });

    it('lets an authorised person mark excess hours as not chargeable, up to what is uncovered', async () => {
      const student = await newStudent('Exception');
      await newBill(student.id, { hoursPurchased: 2 });
      await classWith(student.id, 240); // 4h used, 2h over

      await expect(accounts.createException(student.id, { hours: '1', reason: 'Goodwill' }, finance)).resolves.toBeDefined();
      await expect(accounts.createException(student.id, { hours: '2', reason: 'Too many' }, finance)).rejects.toThrow(/Only 1.00 hours are uncovered/);
      await accounts.createException(student.id, { hours: '1', reason: 'Goodwill again' }, finance);

      const account = await accounts.get(student.id, finance);
      expect(account.hours).toMatchObject({ uncovered: '0.00', exceptionHours: '2.00', additionalBill: 'EXCEPTION_APPROVED', state: 'NEGATIVE' });
      await expect(accounts.createException(student.id, { hours: '1', reason: 'None left' }, finance)).rejects.toThrow(/no excess hours/);
      const row = await prisma.hourException.findFirstOrThrow({ where: { studentId: student.id } });
      await expect(prisma.hourException.update({ where: { id: row.id }, data: { hours: 99 } })).rejects.toThrow(/append-only/);
    });

    it('lists students with the worst hour balances first and filters by balance', async () => {
      const student = await newStudent('Listed');
      await newBill(student.id, { hoursPurchased: 1 });
      await classWith(student.id, 180);
      const negative = await accounts.list({ search: student.businessId, hours: 'NEGATIVE' }, finance);
      expect(negative.data.map((r) => r.id)).toEqual([student.id]);
      expect(negative.data[0].hours.state).toBe('NEGATIVE');
      expect((await accounts.list({ search: student.businessId, hours: 'POSITIVE' }, finance)).data).toHaveLength(0);
      expect((await accounts.list({ search: student.businessId, additionalBill: 'BILL_MISSING' }, finance)).data).toHaveLength(1);
    });

    it('shows "Bill created" once an extra-hours bill covers the excess', async () => {
      const student = await newStudent('ExtraBill');
      await newBill(student.id, { hoursPurchased: 2 });
      await classWith(student.id, 180); // 1h over
      expect((await accounts.get(student.id, finance)).hours.additionalBill).toBe('BILL_MISSING');

      await newBill(student.id, { billType: 'ADDITIONAL_HOURS', hoursPurchased: 1, productName: 'Extra hours' });
      const account = await accounts.get(student.id, finance);
      expect(account.hours).toMatchObject({ remaining: '0.00', uncovered: '0.00', additionalBill: 'BILL_CREATED' });
      expect(account.bills.find((b) => b.billType === 'ADDITIONAL_HOURS')?.billDate).toBeInstanceOf(Date);
      expect((await accounts.list({ search: student.businessId, additionalBill: 'BILL_CREATED' }, finance)).data).toHaveLength(1);
      expect((await accounts.list({ search: student.businessId, additionalBill: 'NOT_REQUIRED' }, finance)).data).toHaveLength(0);
    });

    it('filters by parent name, course, payment status and billing period, and totals billed and collected', async () => {
      const student = await newStudent('AcctFilters');
      const parent = `Kin${run}`;
      await prisma.lead.update({ where: { id: student.leadId }, data: { lastName: parent } });
      const course = `Physics ${run}`;
      await newBill(student.id, { productName: course, billType: 'RECURRING_TUITION', billingMonth: new Date('2026-10-01'), hoursPurchased: 8, amountPaid: 1000, outstanding: 0, status: 'PAID' });
      await newBill(student.id, { productName: 'Package', createdAt: new Date('2026-11-15T08:00:00Z'), amountPaid: 400, outstanding: 600, status: 'PARTIALLY_PAID' });

      const byParent = await accounts.list({ search: `parent ${parent}` }, finance);
      expect(byParent.data.map((r) => r.id)).toEqual([student.id]);
      expect(byParent.data[0].totals).toEqual([{ currency: 'AED', billed: '2000.00', collected: '1400.00', outstanding: '600.00' }]);
      expect(byParent.data[0].enrollmentState).toBe('PENDING');

      const q = { search: student.businessId };
      expect((await accounts.list({ ...q, course }, finance)).data).toHaveLength(1);
      expect((await accounts.list({ ...q, course: 'Chemistry' }, finance)).data).toHaveLength(0);
      expect((await accounts.list({ ...q, paymentStatus: 'PAID' }, finance)).data).toHaveLength(1);
      expect((await accounts.list({ ...q, paymentStatus: 'OVERDUE' }, finance)).data).toHaveLength(0);
      // A monthly bill counts in its billing month; any other bill on the day it was made.
      expect((await accounts.list({ ...q, periodFrom: '2026-10-01', periodTo: '2026-10-31' }, finance)).data).toHaveLength(1);
      expect((await accounts.list({ ...q, periodFrom: '2026-11-01', periodTo: '2026-11-30' }, finance)).data).toHaveLength(1);
      expect((await accounts.list({ ...q, periodFrom: '2026-09-01', periodTo: '2026-09-30' }, finance)).data).toHaveLength(0);
      // Bill filters apply to the same bill: the October bill is paid, the November one is not.
      expect((await accounts.list({ ...q, periodFrom: '2026-10-01', periodTo: '2026-10-31', paymentStatus: 'PARTIALLY_PAID' }, finance)).data).toHaveLength(0);

      expect((await accounts.filterOptions(finance)).courses).toContain(course);
    });
  });
});
