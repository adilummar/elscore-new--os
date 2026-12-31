/**
 * The whole path from "the parent paid" to an enrolled student, against a REAL PostgreSQL database.
 * Skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts for how to run).
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { SalesWorkService } from '../../analytics/sales-work.service';
import { leadsWithPaymentPending } from '../../follow-up/payment-pending';
import { MentoringAccessService } from '../../mentoring/mentoring-access.service';
import { MentoringHandoverService } from '../../mentoring/mentoring-handover.service';
import { MentoringHistoryService } from '../../mentoring/mentoring-history.service';
import { MentoringTutorService } from '../../mentoring/mentoring-tutor.service';
import { MentoringWorkflowService } from '../../mentoring/mentoring-workflow.service';
import { openTodoIds } from '../../notification/todo';
import { StudentService } from '../../student/student.service';
import { businessTodayIso } from '../business-day';
import { AccountService } from '../cash-bank/account.service';
import { ExchangeRateService } from '../cash-bank/exchange-rate.service';
import { LedgerService } from '../cash-bank/ledger.service';
import { DirectoryService } from '../receivables/directory.service';

import { BillService } from './bill.service';
import { SendQuotationPaymentDto } from './dto/income.dto';
import { PaymentAlertsService } from './payment-alerts.service';
import { PaymentVerificationService } from './payment-verification.service';
import { QuotationPaymentService } from './quotation-payment.service';

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describeDb('Quotation to enrolment (real database)', () => {
  let prisma: PrismaService;
  let bills: BillService;
  let income: PaymentVerificationService;
  let alerts: PaymentAlertsService;
  let send: QuotationPaymentService;
  let handover: MentoringHandoverService;
  let aed: string;
  let sales: string;
  let salesHead: string;
  let mentor: string;
  let exec: string;
  let manager: string;
  let mentoringHead: string;
  const autoAllocate = jest.fn().mockResolvedValue({ allocated: false });
  let ref: { subjectId: string; curriculumId: string; gradeId: string };

  const run = Date.now().toString(36) + 'q';
  const perms: Record<string, string[]> = {};
  let seq = 0;
  const TODAY = businessTodayIso();

  const newUser = async (label: string, p: string[]) => {
    const u = await prisma.user.create({ data: { email: `${label}-${run}@it.test`, passwordHash: 'x' } });
    perms[u.id] = p;
    return u.id;
  };

  const newLead = () =>
    prisma.lead.create({
      data: { businessId: `LED-${run}${++seq}`, firstName: 'Parent', primaryPhone: `+971${Date.now()}${seq}`, source: 'GOOGLE', creationChannel: 'SALES_HEAD', status: 'NEGOTIATION', createdByUserId: sales, assignedToUserId: sales },
    });

  const newStudent = async (leadId: string, { demo = true } = {}) => {
    const n = ++seq;
    const s = await prisma.student.create({ data: { businessId: `STU-${run}${n}`, leadId, firstName: `Child${n}` } });
    const r = await prisma.requirement.create({ data: { businessId: `REQ-${run}${n}`, studentId: s.id, ...ref, monthlyHours: 8 } });
    if (demo) await completeDemo(s.id, r.id);
    return { id: s.id, requirementId: r.id };
  };

  const completeDemo = (studentId: string, requirementId: string) =>
    prisma.demo.create({ data: { businessId: `DEM-${run}${++seq}`, studentId, requirementId, ...ref, status: 'COMPLETED', scheduledAt: new Date(), durationMinutes: 45, bookedByUserId: sales } });

  /** 8 hours at 50.00 with an offer of 45.00: 360.00 a month, plus a registration fee before enrolment. */
  const quote = (leadId: string, studentId: string, fee = 200) =>
    prisma.quotation.create({
      data: {
        quotationNumber: `QUO-${run}${++seq}`, studentId, leadId, quotationDate: new Date(), status: 'GENERATED', createdBy: sales,
        parentName: 'Parent', parentPhone: '1', studentName: 'Child', curriculumName: 'CBSE', gradeName: '8',
        normalMonthlyTotal: 400, offerMonthlyTotal: 360, registrationFee: fee, totalAmountDue: 360 + fee,
        lineItems: { create: [{ subjectId: ref.subjectId, subjectName: 'Maths', curriculumName: 'CBSE', gradeName: '8', pricingSource: 'SLAB', monthlyHours: 8, originalHourlyRate: 50, appliedOfferHourlyRate: 45, normalMonthlyAmount: 400, offerMonthlyAmount: 360 }] },
      },
    });

  const paid = (amountReceived: string, over: Partial<SendQuotationPaymentDto> = {}): SendQuotationPaymentDto => ({
    amountReceived, paymentDate: TODAY, paymentMethod: 'Bank transfer', receivedInto: 'BANK', transactionReference: `TX-${run}-${++seq}`, ...over,
  });

  const billOf = (quotationId: string) =>
    prisma.invoice.findFirstOrThrow({ where: { quotationId }, orderBy: { createdAt: 'desc' }, include: { lineItems: true, paymentSubmissions: { orderBy: { submittedAt: 'desc' } } } });
  const quotationOf = (id: string) => prisma.quotation.findUniqueOrThrow({ where: { id } });
  const isEnrolled = async (studentId: string) => (await prisma.enrollmentHandover.count({ where: { studentId } })) === 1;
  const told = (entityId: string, recipientUserId: string, type: string) => prisma.notification.count({ where: { entityId, recipientUserId, type } });

  /** Send and verify in one go; returns the bill afterwards. */
  const sendAndVerify = async (quotationId: string, dto: SendQuotationPaymentDto, by = sales) => {
    await send.send(quotationId, dto, by);
    const bill = await billOf(quotationId);
    const result = await income.verify(bill.paymentSubmissions[0].id, { accountId: aed }, exec);
    return { bill: await billOf(quotationId), result };
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const audit = { recordInTx: jest.fn(), record: jest.fn() } as never;
    const rbac = { getPermissionsForUser: (id: string) => Promise.resolve(new Set(perms[id] ?? [])) } as never;
    const ids = new IdGeneratorService(prisma);
    const ledger = new LedgerService(prisma, ids, audit);
    const accounts = new AccountService(prisma, ids, audit, ledger, new ExchangeRateService(prisma, audit));
    const allocation = { autoAllocateInTx: autoAllocate } as never;
    handover = new MentoringHandoverService(prisma, audit, allocation);
    // Recipients come from the same permission table as everything else here.
    const directory = { usersWithPermission: (code: string) => Promise.resolve(Object.keys(perms).filter((id) => perms[id].includes(code))) } as unknown as DirectoryService;
    alerts = new PaymentAlertsService(prisma, directory, handover);
    bills = new BillService(prisma, ids, audit, rbac);
    income = new PaymentVerificationService(prisma, ids, audit, ledger, bills, alerts);
    send = new QuotationPaymentService(prisma, ids, audit, bills, alerts);

    sales = await newUser('sales', ['finance.bill.create.sales', 'finance.submission.create']);
    salesHead = await newUser('sales-head', ['finance.bill.read.sales', 'finance.bill.create.sales']);
    mentor = await newUser('mentor', ['finance.bill.create.academics', 'finance.submission.create']);
    exec = await newUser('exec', ['finance.bill.read.all', 'finance.submission.read', 'finance.submission.verify']);
    manager = await newUser('manager', ['finance.bill.read.all', 'finance.bill.cancel', 'finance.submission.verify', 'finance.collection.reverse']);
    mentoringHead = await newUser('mentoring-head', ['mentoring.allocation.manage']);

    const code = `Q${run}`.toUpperCase();
    ref = {
      subjectId: (await prisma.subject.create({ data: { code, name: `Maths ${run}` } })).id,
      curriculumId: (await prisma.curriculum.create({ data: { code, name: `CBSE ${run}` } })).id,
      gradeId: (await prisma.grade.create({ data: { code, name: `Grade 8 ${run}`, sortOrder: 8 } })).id,
    };
    aed = (await accounts.create({ name: `QF ${run} AED`, currency: 'AED', type: 'BANK', openingBalance: '0.00', openingBalanceDate: '2026-01-01' }, exec)).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('one press by Sales and one check by Finance bill, receipt, accept and enrol the student', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const q = await quote(lead.id, student.id);

    await send.send(q.id, paid('560.00'), sales);
    const bill = await billOf(q.id);
    expect(bill).toMatchObject({ sourceDepartment: 'SALES', billType: 'NEW_SALE', status: 'ISSUED', createdBy: sales });
    expect(bill.total.toFixed(2)).toBe('560.00');
    expect(bill.lineItems.map((l) => [l.type, l.totalAmount.toFixed(2)]).sort()).toEqual([['REGISTRATION_FEE', '200.00'], ['TUITION', '360.00']]);
    expect(await told(bill.id, exec, 'PAYMENT_TO_VERIFY')).toBe(1);
    expect(await isEnrolled(student.id)).toBe(false);

    // The sender can never check their own payment.
    await expect(income.verify(bill.paymentSubmissions[0].id, { accountId: aed }, sales)).rejects.toBeInstanceOf(ForbiddenException);

    const done = await income.verify(bill.paymentSubmissions[0].id, { accountId: aed }, exec);
    expect(done.enrolment).toEqual({ state: 'ENROLLED', studentIds: [student.id] });
    expect((await billOf(q.id)).status).toBe('PAID');
    expect((await quotationOf(q.id)).financeAcceptedById).toBe(exec);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe('ENROLLED');
    expect(await isEnrolled(student.id)).toBe(true);
    expect(await told(bill.id, sales, 'PAYMENT_VERIFIED')).toBe(1);
    const activation = await prisma.mentoringActivation.findFirstOrThrow({ where: { studentId: student.id } });
    expect(await told(activation.id, mentoringHead, 'STUDENT_ENROLLED_BY_PAYMENT')).toBe(1);
  });

  it('a Mentoring Head whom Mentoring already told to assign a Mentor gets no second alert', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const q = await quote(lead.id, student.id);
    autoAllocate.mockImplementationOnce(async (tx: PrismaService, activationId: string) => {
      await tx.notification.create({
        data: { recipientUserId: mentoringHead, type: 'MENTORING_AWAITING_ALLOCATION', entityType: 'MentoringActivation', entityId: activationId, action: '/', message: 'Assign a Mentor' },
      });
      return { allocated: false };
    });
    await send.send(q.id, paid('560.00'), sales);
    await income.verify((await billOf(q.id)).paymentSubmissions[0].id, { accountId: aed }, exec);
    const activation = await prisma.mentoringActivation.findFirstOrThrow({ where: { studentId: student.id } });
    expect(await prisma.notification.count({ where: { entityId: activation.id, recipientUserId: mentoringHead } })).toBe(1);
  });

  it('keeps the bank Sales chose, shows it to Finance, and refuses one Finance could not verify into', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const q = await quote(lead.id, student.id);
    const account = (over: object) => prisma.financeAccount.create({ data: { businessId: `ACC-${run}${++seq}`, name: `Pick ${seq}`, type: 'BANK', currency: 'AED', openingBalanceDate: new Date('2026-01-01'), createdBy: exec, ...over } });
    const [cash, rupees, closed] = [await account({ type: 'CASH' }), await account({ currency: 'INR' }), await account({ status: 'INACTIVE' })];

    const offered = await income.paymentAccounts('AED');
    expect(offered.map((a) => a.id)).toEqual(expect.arrayContaining([aed, cash.id]));
    expect(offered.map((a) => a.id)).not.toEqual(expect.arrayContaining([rupees.id]));
    expect(offered.map((a) => a.id)).not.toEqual(expect.arrayContaining([closed.id]));
    expect(Object.keys(offered[0]).sort()).toEqual(['id', 'name', 'type']);

    await expect(send.send(q.id, paid('560.00', { accountId: rupees.id }), sales)).rejects.toThrow(/Choose an account in AED/);
    await expect(send.send(q.id, paid('560.00', { accountId: closed.id }), sales)).rejects.toThrow(/not open any more/);
    expect(await prisma.invoice.count({ where: { quotationId: q.id } })).toBe(0);

    // The account's own type is what counts, whatever the form said.
    await send.send(q.id, paid('560.00', { accountId: cash.id, receivedInto: 'BANK' }), sales);
    const bill = await billOf(q.id);
    expect(bill.paymentSubmissions[0]).toMatchObject({ receivedInto: 'CASH', paidIntoAccountId: cash.id });
    const queue = await income.list({ search: bill.businessId } as never);
    expect((queue.data[0] as unknown as { paidIntoAccount: object }).paidIntoAccount).toEqual({ id: cash.id, name: cash.name, type: 'CASH' });

    // Corrected to the bank account after Finance sent it back; Finance still has the last word on the account.
    await income.returnToSubmitter(bill.paymentSubmissions[0].id, 'It came to the bank', exec);
    await income.resubmit(bill.paymentSubmissions[0].id, paid('560.00', { accountId: aed }), sales);
    expect((await billOf(q.id)).paymentSubmissions[0]).toMatchObject({ receivedInto: 'BANK', paidIntoAccountId: aed });
    await income.verify(bill.paymentSubmissions[0].id, { accountId: aed }, exec);
    expect((await billOf(q.id)).status).toBe('PAID');
  });

  it('after the sale is closed, Sales can add a subject to the enrolled child and another child with subjects', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    await sendAndVerify((await quote(lead.id, student.id)).id, paid('560.00'));
    expect(await isEnrolled(student.id)).toBe(true);
    // The counters come with the seed, not the migrations.
    for (const key of ['RQT', 'STU']) await prisma.sequence.upsert({ where: { entityType: key }, update: {}, create: { entityType: key, prefix: key } });
    const history = new MentoringHistoryService({ recordInTx: jest.fn() } as never);
    const workflow = new MentoringWorkflowService(prisma, new MentoringAccessService({} as never), history, new MentoringTutorService(prisma, history));
    const students = new StudentService(prisma, { recordInTx: jest.fn() } as never, new IdGeneratorService(prisma), handover, undefined, undefined, workflow);
    const code = `S${run}${++seq}`.toUpperCase();
    const science = await prisma.subject.create({ data: { code, name: `Science ${code}` } });

    // Another subject for the enrolled child goes to Mentoring, in the history as added by Sales.
    const dto = { subjectId: science.id, curriculumId: ref.curriculumId, gradeId: ref.gradeId, monthlyHours: 4 };
    const added = await students.createRequirement(student.id, dto, sales, false);
    const activation = await prisma.mentoringActivation.findFirstOrThrow({ where: { studentId: student.id } });
    expect(await prisma.mentoringEvent.findFirstOrThrow({ where: { activationId: activation.id, type: 'MENTORING_SUBJECT_ADDED' } })).toMatchObject({ actorUserId: sales, payload: expect.objectContaining({ requirementId: added.id, source: 'SALES' }) });
    await expect(students.createRequirement(student.id, dto, sales, false)).rejects.toThrow('already one of this student');
    // Everything else about the enrolled child stays with the Mentor.
    await expect(students.updateRequirement(added.id, { monthlyHours: 9 }, sales, false)).rejects.toBeInstanceOf(ForbiddenException);

    // A brother or sister with two subjects stays with Sales until their own demo and payment.
    const sibling = await students.saveBundle(lead.id, null, { firstName: 'Second child', curriculumId: ref.curriculumId, gradeId: ref.gradeId, subjectIds: [ref.subjectId, science.id] }, sales, false);
    expect(sibling?.requirements).toHaveLength(2);
    expect(await isEnrolled(sibling!.id)).toBe(false);
    await completeDemo(sibling!.id, sibling!.requirements[0].id);
    await sendAndVerify((await quote(lead.id, sibling!.id, 0)).id, paid('360.00'));
    expect(await isEnrolled(sibling!.id)).toBe(true);
  });

  it('pressing Send twice at once makes one bill', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const q = await quote(lead.id, student.id);
    const results = await Promise.allSettled([send.send(q.id, paid('560.00'), sales), send.send(q.id, paid('560.00'), sales)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.invoice.count({ where: { quotationId: q.id } })).toBe(1);
  });

  it('before enrolment only one quotation per student can be sent, so the registration fee is never charged twice', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const [a, b] = [await quote(lead.id, student.id), await quote(lead.id, student.id)];
    const results = await Promise.allSettled([send.send(a.id, paid('560.00'), sales), send.send(b.id, paid('560.00'), sales)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.invoice.count({ where: { studentId: student.id } })).toBe(1);
  });

  it('a quotation the Sales Head has not verified cannot reach Finance, not by a hand-made bill either', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const q = await quote(lead.id, student.id);
    const mark = (headCheck: string) => prisma.quotation.update({ where: { id: q.id }, data: { headCheck } });
    const byHand = (by: string) => bills.create({
      studentId: student.id, department: 'SALES', billType: 'NEW_SALE', currency: 'AED', productName: 'First month', dueDate: TODAY,
      lineItems: [{ type: 'TUITION', description: 'Maths', quantity: 1, unitAmount: '100.00' }],
    } as never, by);

    await mark('PENDING');
    await expect(send.send(q.id, paid('560.00'), sales)).rejects.toThrow('has not verified this quotation');
    await expect(byHand(sales)).rejects.toThrow('has not verified');
    expect(await bills.quotationPriceFor(student.id, sales)).toEqual(await bills.quotationPriceFor((await newStudent(lead.id)).id, sales));
    await mark('REJECTED');
    await expect(send.send(q.id, paid('560.00'), sales)).rejects.toThrow('rejected this quotation');
    expect(await prisma.invoice.count({ where: { studentId: student.id } })).toBe(0);

    await mark('APPROVED');
    expect(await bills.quotationPriceFor(student.id, sales)).not.toBeNull();
    await send.send(q.id, paid('560.00'), sales);
    expect((await quotationOf(q.id)).sentToFinanceAt).not.toBeNull();
  });

  it('a returned payment is corrected on the same bill', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const q = await quote(lead.id, student.id);
    await send.send(q.id, paid('560.00'), sales);
    const { id, paymentSubmissions: [sub] } = await billOf(q.id);

    await income.returnToSubmitter(sub.id, 'The screenshot is unreadable', exec);
    expect(await quotationOf(q.id)).toMatchObject({ financeDecision: 'RETURNED', financeDecisionReason: 'The screenshot is unreadable' });
    expect((await quotationOf(q.id)).sentToFinanceAt).not.toBeNull();
    expect(await told(id, sales, 'PAYMENT_RETURNED')).toBe(1);

    await income.resubmit(sub.id, paid('560.00'), sales);
    expect((await quotationOf(q.id)).financeDecision).toBeNull();
    await income.verify(sub.id, { accountId: aed }, exec);
    expect(await isEnrolled(student.id)).toBe(true);
    expect(await prisma.invoice.count({ where: { quotationId: q.id } })).toBe(1);
  });

  it('a returned quotation can be withdrawn and another one sent with the same payment', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const [old, changed] = [await quote(lead.id, student.id), await quote(lead.id, student.id)];
    await send.send(old.id, paid('560.00'), sales);
    await expect(send.withdraw(old.id, 'Changed subjects', sales)).rejects.toThrow(/checking this payment/);
    await income.returnToSubmitter((await billOf(old.id)).paymentSubmissions[0].id, 'Parent changed the subjects', exec);

    await send.withdraw(old.id, 'Changed subjects', sales);
    expect((await billOf(old.id)).status).toBe('VOIDED');
    expect(await quotationOf(old.id)).toMatchObject({ financeDecision: 'WITHDRAWN', sentToFinanceAt: null });
    await expect(send.send(changed.id, paid('560.00'), sales)).resolves.toBeUndefined();
  });

  it('rejecting cancels the unpaid bill, tells the Sales Head, and the quotation can be sent again', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const q = await quote(lead.id, student.id);
    await send.send(q.id, paid('560.00'), sales);
    const first = await billOf(q.id);
    await income.reject(first.paymentSubmissions[0].id, 'The money never arrived', exec);

    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: first.id } })).status).toBe('VOIDED');
    expect(await quotationOf(q.id)).toMatchObject({ financeDecision: 'REJECTED', sentToFinanceAt: null, financeAcceptedAt: null });
    expect(await told(first.id, salesHead, 'PAYMENT_REJECTED')).toBe(1);

    const { bill } = await sendAndVerify(q.id, paid('560.00'));
    expect(bill.id).not.toBe(first.id);
    expect(bill.status).toBe('PAID');
  });

  it('a part payment enrols, and Sales collects and is reminded about the rest', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const q = await quote(lead.id, student.id);
    await expect(send.send(q.id, paid('300.00'), sales)).rejects.toThrow(/date the rest is due/);

    const { bill } = await sendAndVerify(q.id, paid('300.00', { restDueDate: TODAY }));
    expect(bill.status).toBe('PARTIALLY_PAID');
    expect(bill.outstanding.toFixed(2)).toBe('260.00');
    expect(await isEnrolled(student.id)).toBe(true);

    const now = new Date();
    await alerts.runTimed(now);
    await alerts.runTimed(now);
    expect(await told(bill.id, sales, 'PAYMENT_REST_DUE')).toBe(1);
    await alerts.runTimed(new Date(now.getTime() + 2 * DAY));
    expect(await told(bill.id, sales, 'PAYMENT_REST_DUE')).toBe(1);
    await alerts.runTimed(new Date(now.getTime() + 3 * DAY));
    expect(await told(bill.id, sales, 'PAYMENT_REST_DUE')).toBe(2);
    expect(await told(bill.id, salesHead, 'PAYMENT_REST_DUE')).toBe(0);
    await alerts.runTimed(new Date(now.getTime() + 7 * DAY));
    expect(await told(bill.id, salesHead, 'PAYMENT_REST_DUE')).toBe(1);

    // Sales still collects on the same bill after enrolment.
    const rest = await income.submit(bill.id, { ...paid('260.00'), idempotencyKey: `${run}-rest` }, sales);
    await income.verify(rest.id, { accountId: aed }, exec);
    expect((await billOf(q.id)).status).toBe('PAID');
  });

  it('the next payment date moves the reminders, a missed call reminds on the day to call again, and a second part payment asks for a new date', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const q = await quote(lead.id, student.id);
    const { bill } = await sendAndVerify(q.id, paid('300.00', { restDueDate: TODAY }));
    const now = new Date();
    const inDays = (n: number) => new Date(new Date(`${TODAY}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
    const count = () => told(bill.id, sales, 'PAYMENT_REST_DUE');

    await expect(bills.setNextPayment(bill.id, { outcome: 'PROMISED_TO_PAY', date: inDays(-1) }, sales)).rejects.toThrow(/past/);
    await expect(bills.setNextPayment(bill.id, { outcome: 'PROMISED_TO_PAY', date: inDays(5) }, mentor)).rejects.toThrow(/not found/);

    await bills.setNextPayment(bill.id, { outcome: 'PROMISED_TO_PAY', date: inDays(5), notes: 'After salary' }, sales);
    expect((await billOf(q.id)).dueDate?.toISOString().slice(0, 10)).toBe(inDays(5));
    expect((await billOf(q.id)).revision).toBe(bill.revision);
    await alerts.runTimed(new Date(now.getTime() + 4 * DAY));
    expect(await count()).toBe(0);
    await alerts.runTimed(new Date(now.getTime() + 5 * DAY));
    expect(await count()).toBe(1);

    await bills.setNextPayment(bill.id, { outcome: 'NO_ANSWER', date: inDays(7) }, sales);
    expect((await billOf(q.id)).dueDate?.toISOString().slice(0, 10)).toBe(inDays(5));
    await alerts.runTimed(new Date(now.getTime() + 6 * DAY));
    expect(await count()).toBe(1);
    await alerts.runTimed(new Date(now.getTime() + 7 * DAY));
    expect(await count()).toBe(2);
    const call = await prisma.notification.findFirstOrThrow({ where: { entityId: bill.id, recipientUserId: sales, message: { startsWith: 'Call the family' } } });
    expect(call.action).toBe(`/leads/${lead.id}?tab=finance`);

    // The day's list of the counsellor, on the day to call again.
    const work = await new SalesWorkService(prisma).getWork(sales, new Date(now.getTime() + 7 * DAY));
    expect(work.items.find((i) => i.id === `rest:${bill.id}`)).toMatchObject({ kind: 'payment', task: 'Call about the pending payment', state: 'today', detail: 'AED 260' });
    expect(await openTodoIds(prisma, [{ ...call, entityId: bill.id }], sales, new Date(now.getTime() + 7 * DAY))).toEqual(new Set([call.id]));

    const second = await income.submit(bill.id, { ...paid('100.00'), idempotencyKey: `${run}-second`, restDueDate: inDays(20) }, sales);
    expect((await billOf(q.id)).dueDate?.toISOString().slice(0, 10)).toBe(inDays(20));
    expect(await openTodoIds(prisma, [{ ...call, entityId: bill.id }], sales, new Date(now.getTime() + 7 * DAY))).toEqual(new Set());
    await income.verify(second.id, { accountId: aed }, exec);
    const last = await income.submit(bill.id, { ...paid('160.00'), idempotencyKey: `${run}-last`, restDueDate: inDays(30) }, sales);
    expect((await billOf(q.id)).dueDate?.toISOString().slice(0, 10)).toBe(inDays(20));
    await income.verify(last.id, { accountId: aed }, exec);
    await expect(bills.setNextPayment(bill.id, { outcome: 'NO_ANSWER', date: inDays(1) }, sales)).rejects.toThrow(/Nothing is left/);
  });

  it('records only the bill amount when the parent pays more, and notes the extra', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const q = await quote(lead.id, student.id);
    const { bill } = await sendAndVerify(q.id, paid('600.00'));
    expect(bill.amountPaid.toFixed(2)).toBe('560.00');
    expect(bill.paymentSubmissions[0].extraReceived?.toFixed(2)).toBe('40.00');
  });

  it('without a completed demo the money counts, and the student is enrolled when the demo is completed', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id, { demo: false });
    const q = await quote(lead.id, student.id);
    const { bill, result } = await sendAndVerify(q.id, paid('560.00'));
    expect(bill.status).toBe('PAID');
    expect(result.enrolment?.state).toBe('NO_DEMO');
    expect(await isEnrolled(student.id)).toBe(false);

    await completeDemo(student.id, student.requirementId);
    await alerts.demoCompleted(student.id, exec);
    expect(await isEnrolled(student.id)).toBe(true);
  });

  it('the hourly check enrols a paid student that was missed', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id, { demo: false });
    await sendAndVerify((await quote(lead.id, student.id)).id, paid('560.00'));
    await completeDemo(student.id, student.requirementId);
    await alerts.runTimed();
    expect(await isEnrolled(student.id)).toBe(true);
  });

  it('only the paid child goes to Mentoring, and a brother follows with his own payment', async () => {
    const lead = await newLead();
    const [a, b] = [await newStudent(lead.id), await newStudent(lead.id)];
    await sendAndVerify((await quote(lead.id, a.id)).id, paid('560.00', { transactionReference: `FAMILY-${run}` }));
    expect([await isEnrolled(a.id), await isEnrolled(b.id)]).toEqual([true, false]);

    // One transfer for both: a warning for Finance, not a block.
    await send.send((await quote(lead.id, b.id)).id, paid('560.00', { transactionReference: `family-${run}` }), sales);
    const sub = await prisma.paymentSubmission.findFirstOrThrow({ where: { invoice: { studentId: b.id } } });
    const listed = (await income.list({ status: 'PENDING_VERIFICATION', search: sub.businessId })).data[0];
    expect(listed.sameReference).toHaveLength(1);
    await income.verify(sub.id, { accountId: aed }, exec);
    expect(await isEnrolled(b.id)).toBe(true);
  });

  it('a demo of the first child does not enrol the second: their own demo, or the Sales Head skipping it, does', async () => {
    const lead = await newLead();
    const a = await newStudent(lead.id);
    await sendAndVerify((await quote(lead.id, a.id)).id, paid('560.00'));
    const [b, c] = [await newStudent(lead.id, { demo: false }), await newStudent(lead.id, { demo: false })];
    for (const s of [b, c]) {
      const { result } = await sendAndVerify((await quote(lead.id, s.id)).id, paid('560.00'));
      expect(result.enrolment?.state).toBe('NO_DEMO');
    }
    await alerts.runTimed();
    expect([await isEnrolled(b.id), await isEnrolled(c.id)]).toEqual([false, false]);

    await completeDemo(b.id, b.requirementId);
    await alerts.demoCompleted(b.id, exec);
    expect([await isEnrolled(b.id), await isEnrolled(c.id)]).toEqual([true, false]);

    const audit = { recordInTx: jest.fn() };
    const students = new StudentService(prisma, audit as never, new IdGeneratorService(prisma), handover, undefined, alerts);
    await expect(students.skipDemo(c.id, '  ', salesHead)).rejects.toBeInstanceOf(BadRequestException);
    const both = await Promise.allSettled([students.skipDemo(c.id, 'Same tutor as the brother', salesHead), students.skipDemo(c.id, 'Same tutor as the brother', salesHead)]);
    expect(both.filter((r) => r.status === 'fulfilled').map((r) => (r as PromiseFulfilledResult<unknown>).value)).toEqual([{ enrolled: true }]);
    expect(audit.recordInTx).toHaveBeenCalledTimes(1);
    expect(await prisma.student.findUnique({ where: { id: c.id } })).toMatchObject({ demoSkippedById: salesHead, demoSkippedReason: 'Same tutor as the brother' });
  });

  it('a skipped demo needs an enrolled brother or sister, and a fee is never removed from a quotation that has one', async () => {
    const lead = await newLead();
    const [only, other] = [await newStudent(lead.id, { demo: false }), await newStudent(lead.id)];
    const students = new StudentService(prisma, { recordInTx: jest.fn() } as never, new IdGeneratorService(prisma), handover, undefined, alerts);
    await expect(students.skipDemo(only.id, 'No time', salesHead)).rejects.toThrow(/already enrolled/);
    await expect(students.skipDemo(other.id, 'No time', salesHead)).rejects.toThrow(/already completed/);
    const q = await quote(lead.id, only.id);
    await expect(prisma.quotation.update({ where: { id: q.id }, data: { feeRemovedReason: 'x' } })).rejects.toThrow();
    // Without the fee the bill has tuition only.
    const free = await quote(lead.id, other.id, 0);
    const { bill } = await sendAndVerify(free.id, paid('360.00'));
    expect(bill.lineItems.map((l) => l.type)).toEqual(['TUITION']);
  });

  it('a reversed payment is owed again and the student stays enrolled', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    const { bill, result } = await sendAndVerify((await quote(lead.id, student.id)).id, paid('560.00'));
    const activation = await prisma.mentoringActivation.update({ where: { studentId: student.id }, data: { currentMentorUserId: mentor } });

    await income.reverseCollection(result.collection.id, { reason: 'The bank returned the transfer.' }, manager);
    const after = await prisma.invoice.findUniqueOrThrow({ where: { id: bill.id } });
    expect(after.outstanding.toFixed(2)).toBe('560.00');
    expect(await isEnrolled(student.id)).toBe(true);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe('ENROLLED');
    expect(await told(bill.id, sales, 'PAYMENT_REVERSED')).toBe(1);
    expect(await told(bill.id, mentor, 'PAYMENT_REVERSED')).toBe(1);
    expect(activation.id).toBeDefined();
  });

  it('after enrolment the Mentor sends the monthly payment, once per month and without a registration fee', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    await sendAndVerify((await quote(lead.id, student.id)).id, paid('560.00'));
    await prisma.mentoringActivation.update({ where: { studentId: student.id }, data: { currentMentorUserId: mentor } });

    const next = await quote(lead.id, student.id, 0);
    await expect(send.send(next.id, paid('360.00'), sales)).rejects.toBeInstanceOf(ForbiddenException);
    const withFee = await quote(lead.id, student.id, 200);
    await expect(send.send(withFee.id, paid('560.00'), mentor)).rejects.toThrow(/registration fee/);

    const { bill } = await sendAndVerify(next.id, paid('360.00', { billingMonth: '2027-01' }), mentor);
    expect(bill).toMatchObject({ sourceDepartment: 'ACADEMICS', billType: 'RECURRING_TUITION', status: 'PAID' });
    expect(bill.billingMonth?.toISOString().slice(0, 7)).toBe('2027-01');
    expect(bill.hoursPurchased?.toFixed(2)).toBe('8.00');

    const again = await quote(lead.id, student.id, 0);
    await expect(send.send(again.id, paid('360.00', { billingMonth: '2027-01' }), mentor)).rejects.toThrow(/already bills this student/);
    await expect(send.send(again.id, paid('360.00', { billingMonth: '2027-02' }), mentor)).resolves.toBeUndefined();

    // A new Mentor takes over the student: they can open and collect the bill, the old one can no longer submit.
    const newMentor = await newUser('mentor2', ['finance.bill.create.academics', 'finance.submission.create']);
    await prisma.mentoringActivation.update({ where: { studentId: student.id }, data: { currentMentorUserId: newMentor } });
    expect((await bills.get(bill.id, newMentor)).id).toBe(bill.id);
    await expect(income.submit(bill.id, { ...paid('1.00'), idempotencyKey: `${run}-old` }, mentor)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('reminds about payments that stop moving, each once', async () => {
    const lead = await newLead();
    const [a, b] = [await newStudent(lead.id), await newStudent(lead.id)];
    const [qa, qb] = [await quote(lead.id, a.id), await quote(lead.id, b.id)];
    await send.send(qa.id, paid('560.00'), sales);
    await send.send(qb.id, paid('560.00'), sales);
    const [waiting, returned] = [await billOf(qa.id), await billOf(qb.id)];
    await income.returnToSubmitter(returned.paymentSubmissions[0].id, 'Wrong amount', exec);

    const now = Date.now();
    await alerts.runTimed(new Date(now + 23 * HOUR));
    expect(await told(waiting.id, manager, 'PAYMENT_CHECK_LATE')).toBe(0);
    await alerts.runTimed(new Date(now + 25 * HOUR));
    await alerts.runTimed(new Date(now + 26 * HOUR));
    expect(await told(waiting.id, manager, 'PAYMENT_CHECK_LATE')).toBe(1);
    expect(await told(waiting.id, exec, 'PAYMENT_CHECK_LATE')).toBe(0);
    expect(await told(returned.id, sales, 'PAYMENT_FIX_LATE')).toBe(1);
    expect(await told(returned.id, salesHead, 'PAYMENT_FIX_LATE')).toBe(0);
    await alerts.runTimed(new Date(now + 49 * HOUR));
    expect(await told(returned.id, salesHead, 'PAYMENT_FIX_LATE')).toBe(1);
  });

  it('enrolled before any payment: Sales still sends the first payment with the fee, then the Mentor takes over', async () => {
    const lead = await newLead();
    const [student, sibling] = [await newStudent(lead.id), await newStudent(lead.id)];
    await handover.enrolBeforePayment(student.id, sales);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe('ENROLLED');
    expect((await prisma.enrollmentHandover.findUniqueOrThrow({ where: { studentId: student.id } })).enrolledUnpaidAt).not.toBeNull();
    expect(await isEnrolled(sibling.id)).toBe(false);
    expect(await handover.isPastFirstSale(prisma, student.id)).toBe(false);
    expect(await leadsWithPaymentPending(prisma, [lead.id])).toEqual(new Set([lead.id]));
    await expect(handover.enrolBeforePayment(student.id, sales)).rejects.toThrow(/already enrolled/);

    const q = await quote(lead.id, student.id);
    await expect(send.send(q.id, paid('560.00'), mentor)).rejects.toBeInstanceOf(ForbiddenException);
    const { bill, result } = await sendAndVerify(q.id, paid('560.00'));
    expect(bill).toMatchObject({ sourceDepartment: 'SALES', billType: 'NEW_SALE', status: 'PAID' });
    expect(await handover.isPastFirstSale(prisma, student.id)).toBe(true);
    expect((await leadsWithPaymentPending(prisma, [lead.id])).size).toBe(0);
    // From now on it is the Mentor's, without the fee, also when that first payment is taken back.
    await expect(send.send((await quote(lead.id, student.id)).id, paid('560.00'), sales)).rejects.toThrow(/with Mentoring now/);
    await income.reverseCollection(result.collection.id, { reason: 'Test' }, manager);
    expect(await handover.isPastFirstSale(prisma, student.id)).toBe(true);
    expect((await leadsWithPaymentPending(prisma, [lead.id])).size).toBe(1);
  });

  it('money given back in full, or a cancelled bill, does not count as paid', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id, { demo: false });
    const { result } = await sendAndVerify((await quote(lead.id, student.id)).id, paid('560.00'));
    expect((await handover.paidStudentIds(prisma, lead.id)).has(student.id)).toBe(true);
    await income.reverseCollection(result.collection.id, { reason: 'Test' }, manager);
    expect((await handover.paidStudentIds(prisma, lead.id)).has(student.id)).toBe(false);
  });

  it('asks before a quotation bills a first sale that already has a bill made by hand', async () => {
    const lead = await newLead();
    const student = await newStudent(lead.id);
    await prisma.invoice.create({
      data: { businessId: `INV-H${run}${++seq}`, studentId: student.id, leadId: lead.id, status: 'ISSUED', subtotal: 560, discountAmount: 0, total: 560, amountPaid: 0, outstanding: 560, currency: 'AED', billType: 'NEW_SALE', sourceDepartment: 'SALES', createdBy: sales },
    });
    const q = await quote(lead.id, student.id);
    await expect(send.send(q.id, paid('560.00'), sales)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'POSSIBLE_DUPLICATE' }) });
    expect((await quotationOf(q.id)).sentToFinanceAt).toBeNull();
    await send.send(q.id, paid('560.00', { confirmDuplicate: true }), sales);
    expect((await quotationOf(q.id)).sentToFinanceAt).not.toBeNull();
  });
});
