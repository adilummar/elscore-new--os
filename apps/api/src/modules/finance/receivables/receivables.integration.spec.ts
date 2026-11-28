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
    accounts = new StudentAccountsService(prisma, audit, directory);

    admin = await newUser('admin', []);
    finance = await newUser('finance', ['finance.receivable.read', 'finance.receivable.assign', 'finance.receivable.unbilled']);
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

      const account = await accounts.get(student.id);
      expect(account.hours).toMatchObject({ purchased: '10.00', consumed: '3.00', remaining: '7.00', state: 'POSITIVE', additionalBill: 'NOT_REQUIRED' });
      expect(await alertsFor(student.id)).toHaveLength(0);
    });

    it('alerts once when hours hit zero, then again for negative and missing bill, never repeatedly', async () => {
      const student = await newStudent('Alerts');
      await newBill(student.id, { hoursPurchased: 4 });
      await classWith(student.id, 120);
      await accounts.get(student.id);
      expect((await alertsFor(student.id)).map((n) => n.type)).toEqual([]);

      await classWith(student.id, 120); // exactly 4h used
      await accounts.get(student.id);
      await accounts.get(student.id); // opening it again must not alert again
      expect((await alertsFor(student.id)).map((n) => n.type)).toEqual(['STUDENT_HOURS_ZERO']);

      await classWith(student.id, 90); // 5.5h used, 1.5h over
      const over = await accounts.get(student.id);
      expect(over.hours).toMatchObject({ remaining: '-1.50', state: 'NEGATIVE', uncovered: '1.50', additionalBill: 'BILL_MISSING' });
      await accounts.get(student.id);
      expect((await alertsFor(student.id)).map((n) => n.type).sort()).toEqual(['STUDENT_HOURS_MISSING_BILL', 'STUDENT_HOURS_NEGATIVE', 'STUDENT_HOURS_ZERO']);
    });

    it('lets an authorised person mark excess hours as not chargeable, up to what is uncovered', async () => {
      const student = await newStudent('Exception');
      await newBill(student.id, { hoursPurchased: 2 });
      await classWith(student.id, 240); // 4h used, 2h over

      await expect(accounts.createException(student.id, { hours: '1', reason: 'Goodwill' }, finance)).resolves.toBeDefined();
      await expect(accounts.createException(student.id, { hours: '2', reason: 'Too many' }, finance)).rejects.toThrow(/Only 1.00 hours are uncovered/);
      await accounts.createException(student.id, { hours: '1', reason: 'Goodwill again' }, finance);

      const account = await accounts.get(student.id);
      expect(account.hours).toMatchObject({ uncovered: '0.00', exceptionHours: '2.00', additionalBill: 'EXCEPTION_APPROVED', state: 'NEGATIVE' });
      await expect(accounts.createException(student.id, { hours: '1', reason: 'None left' }, finance)).rejects.toThrow(/no excess hours/);
      const row = await prisma.hourException.findFirstOrThrow({ where: { studentId: student.id } });
      await expect(prisma.hourException.update({ where: { id: row.id }, data: { hours: 99 } })).rejects.toThrow(/append-only/);
    });

    it('lists students with the worst hour balances first and filters by balance', async () => {
      const student = await newStudent('Listed');
      await newBill(student.id, { hoursPurchased: 1 });
      await classWith(student.id, 180);
      const negative = await accounts.list({ search: student.businessId, hours: 'NEGATIVE' });
      expect(negative.data.map((r) => r.id)).toEqual([student.id]);
      expect(negative.data[0].hours.state).toBe('NEGATIVE');
      expect((await accounts.list({ search: student.businessId, hours: 'POSITIVE' })).data).toHaveLength(0);
      expect((await accounts.list({ search: student.businessId, additionalBill: 'BILL_MISSING' })).data).toHaveLength(1);
    });
  });
});
