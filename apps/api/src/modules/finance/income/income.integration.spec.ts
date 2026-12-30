/**
 * Income integration tests against a REAL PostgreSQL database.
 * Skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts for how to run).
 * Audit is stubbed (audit rows reference users) and permissions come from a lookup table.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { AccountService } from '../cash-bank/account.service';
import { ExchangeRateService } from '../cash-bank/exchange-rate.service';
import { LedgerService } from '../cash-bank/ledger.service';

import { renderBillPdf } from './bill-pdf.util';
import { BillService } from './bill.service';
import { CreateBillDto } from './dto/income.dto';
import { PaymentVerificationService } from './payment-verification.service';
import { renderReceiptPdf } from './receipt-pdf.util';
import { SalesTargetService } from '../../sales-target/sales-target.service';
import { ReceiptService } from './receipt.service';

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Income (real database)', () => {
  let prisma: PrismaService;
  let bills: BillService;
  let income: PaymentVerificationService;
  let accounts: AccountService;

  const run = Date.now().toString(36) + 'i';
  const perms: Record<string, string[]> = {};
  let seller: string;
  let exec: string;
  let manager: string;
  let outsider: string;
  let studentId: string;
  let aed: string;
  let inr: string;
  let seq = 0;
  const TODAY = new Date().toISOString().slice(0, 10);

  const newUser = async (label: string, p: string[]) => {
    const u = await prisma.user.create({ data: { email: `${label}-${run}@it.test`, passwordHash: 'x' } });
    perms[u.id] = p;
    return u.id;
  };

  const billDto = (over: Partial<CreateBillDto> = {}): CreateBillDto => ({
    studentId,
    department: 'SALES',
    billType: 'NEW_SALE',
    productName: `Package ${++seq}`,
    currency: 'AED',
    dueDate: '2099-01-01',
    discountAmount: '100.00',
    confirmDuplicate: true, // one student carries every bill in this file
    lineItems: [
      { type: 'REGISTRATION_FEE', description: 'Registration', quantity: 1, unitAmount: '200.00' },
      { type: 'TUITION', description: '10 hours', quantity: 1, unitAmount: '1000.00' },
    ],
    ...over,
  });

  const submit = (billId: string, amount: string, by = seller) =>
    income.submit(billId, { amountReceived: amount, paymentDate: TODAY, paymentMethod: 'Bank transfer', receivedInto: 'BANK' as const, transactionReference: `TX-${++seq}`, idempotencyKey: `${run}-${++seq}` }, by);

  /** The verification queue is global and oldest first, so look through its pages for one submission. */
  const findInQueue = async (id: string) => {
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      const res = await income.list({ status: 'PENDING_VERIFICATION', limit: 100, cursor });
      const hit = (res.data as Array<{ id: string; billChanged: boolean }>).find((s) => s.id === id);
      if (hit) return hit;
      cursor = res.pagination.nextCursor ?? undefined;
      if (!cursor) return undefined;
    }
    return undefined;
  };

  const creditFor = async (invoiceId: string) =>
    (await prisma.targetCreditLedger.aggregate({ where: { invoiceId }, _sum: { amount: true } }))._sum.amount?.toFixed(2) ?? '0.00';

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const audit = { recordInTx: jest.fn(), record: jest.fn() } as never;
    const rbac = { getPermissionsForUser: (id: string) => Promise.resolve(new Set(perms[id] ?? [])) } as never;
    const ids = new IdGeneratorService(prisma);
    const ledger = new LedgerService(prisma, ids, audit);
    accounts = new AccountService(prisma, ids, audit, ledger, new ExchangeRateService(prisma, audit));
    bills = new BillService(prisma, ids, audit, rbac);
    income = new PaymentVerificationService(prisma, ids, audit, ledger, bills, { submitted: jest.fn(), verified: jest.fn().mockResolvedValue({ enrolment: null }), sentBack: jest.fn(), reversed: jest.fn() } as never);

    seller = await newUser('seller', ['finance.bill.create.sales', 'finance.bill.update', 'finance.submission.create']);
    exec = await newUser('exec', ['finance.bill.read.all', 'finance.submission.read', 'finance.submission.verify']);
    manager = await newUser('manager', ['finance.bill.read.all', 'finance.bill.cancel', 'finance.collection.reverse']);
    outsider = await newUser('outsider', []);

    const lead = await prisma.lead.create({
      data: { businessId: `LED-${run}`, firstName: 'Parent', primaryPhone: `+971${Date.now()}`, source: 'GOOGLE', creationChannel: 'SALES_HEAD', createdByUserId: seller, assignedToUserId: seller },
    });
    const student = await prisma.student.create({ data: { businessId: `STU-${run}`, leadId: lead.id, firstName: 'Ayaan' } });
    studentId = student.id;

    const open = { type: 'BANK' as const, openingBalance: '0.00', openingBalanceDate: '2026-01-01' };
    aed = (await accounts.create({ name: `INC ${run} AED`, currency: 'AED', ...open }, exec)).id;
    inr = (await accounts.create({ name: `INC ${run} INR`, currency: 'INR', ...open }, exec)).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('bills', () => {
    it('are created by the department that owns them, with calculated status and scoped visibility', async () => {
      const bill = await bills.create(billDto(), seller);
      expect(bill.total.toFixed(2)).toBe('1100.00');
      expect(bill.paymentStatus).toBe('UNPAID');
      expect(bill.sourceDepartment).toBe('SALES');

      await expect(bills.get(bill.id, outsider)).rejects.toBeInstanceOf(NotFoundException);
      expect((await bills.get(bill.id, exec)).businessId).toBe(bill.businessId);
      expect((await bills.list({ search: bill.businessId }, outsider)).data).toHaveLength(0);
      expect((await bills.list({ search: bill.businessId }, seller)).data).toHaveLength(1);

      await expect(bills.create(billDto({ department: 'ACADEMICS' }), seller)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(bills.create(billDto(), exec)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('enforce the recurring tuition rules: month, hours, one bill per student, month and product', async () => {
      perms[seller] = [...perms[seller], 'finance.bill.create.academics'];
      const base = billDto({ department: 'ACADEMICS', billType: 'RECURRING_TUITION', productName: `Tuition ${run}`, lineItems: [{ type: 'TUITION', description: 'Nov', quantity: 1, unitAmount: '800.00' }], discountAmount: undefined });
      await expect(bills.create({ ...base, hoursPurchased: '8' }, seller)).rejects.toThrow(/billing month/);
      await expect(bills.create({ ...base, billingMonth: '2026-11' }, seller)).rejects.toThrow(/hours/);
      const first = await bills.create({ ...base, billingMonth: '2026-11', hoursPurchased: '8' }, seller);
      await expect(bills.create({ ...base, billingMonth: '2026-11', hoursPurchased: '8' }, seller)).rejects.toBeInstanceOf(ConflictException);
      // A different month, or a different product, is a separate bill
      await expect(bills.create({ ...base, billingMonth: '2026-12', hoursPurchased: '8' }, seller)).resolves.toBeDefined();
      await expect(bills.create({ ...base, productName: `Spoken Arabic ${run}`, billingMonth: '2026-11', hoursPurchased: '4' }, seller)).resolves.toBeDefined();
      // Cancelling frees the slot
      await bills.cancel(first.id, { reason: 'Created by mistake' }, manager);
      await expect(bills.create({ ...base, billingMonth: '2026-11', hoursPurchased: '8' }, seller)).resolves.toBeDefined();
    });

    it('can be corrected with a reason until a payment is verified, then only the due date and notes can change', async () => {
      const bill = await bills.create(billDto(), seller);
      const edited = await bills.update(bill.id, { reason: 'Wrong discount', discountAmount: '200.00' }, seller);
      expect(edited.total.toFixed(2)).toBe('1000.00');
      expect(edited.revision).toBe(2);
      await expect(bills.update(bill.id, { reason: 'x', discountAmount: '0.00' }, outsider)).rejects.toBeInstanceOf(ForbiddenException);

      const sub = await submit(bill.id, '600.00');
      const { collection } = await income.verify(sub.id, { accountId: aed, confirmBillChange: true }, exec);

      // Paid: the amounts are locked for everyone, up or down, the department head included.
      const lowered = { reason: 'Too low', lineItems: [{ type: 'TUITION' as const, description: 'x', quantity: 1, unitAmount: '500.00' }], discountAmount: '0.00' };
      await expect(bills.update(bill.id, lowered, seller)).rejects.toThrow(/verified payment/);
      await expect(bills.update(bill.id, { reason: 'More discount', discountAmount: '300.00' }, seller)).rejects.toThrow(/verified payment/);
      const head = await newUser('sales-head', ['finance.bill.read.sales', 'finance.bill.update']);
      await expect(bills.update(bill.id, { reason: 'Raise it', discountAmount: '0.00' }, head)).rejects.toThrow(/verified payment/);
      await expect(bills.update(bill.id, { reason: 'More hours', hoursPurchased: '99' }, seller)).rejects.toThrow(/verified payment/);
      await expect(bills.update(bill.id, { reason: 'Other month', billingMonth: '2027-01' }, seller)).rejects.toThrow(/verified payment/);

      // Sending the same amounts back (as the form does) with a new due date and notes is fine.
      const same = (await bills.get(bill.id, seller)).lineItems.map((l) => ({ type: l.type, description: l.description, quantity: l.quantity, unitAmount: l.unitAmount.toFixed(2) }));
      const dated = await bills.update(bill.id, { reason: 'Parent asked for more time', dueDate: '2099-03-01', notes: 'Second part after salary', discountAmount: '200.00', lineItems: same }, seller);
      expect(dated.total.toFixed(2)).toBe('1000.00');
      expect(dated.notes).toBe('Second part after salary');

      // Once Finance reverses the payment, the bill can be corrected again.
      await income.reverseCollection(collection.id, { reason: 'Wrong amount agreed' }, manager);
      const fixed = await bills.update(bill.id, { reason: 'Agreed price', discountAmount: '300.00' }, seller);
      expect(fixed.total.toFixed(2)).toBe('900.00');
    });

    it('keep notes and optional hours on a new sale, and filter by date, model, product, creator and parent', async () => {
      const product = `Filter pack ${run}`;
      const bill = await bills.create(billDto({ productName: product, hoursPurchased: '24', notes: '  Paid in two parts, agreed with the head  ' }), seller);
      expect(bill.notes).toBe('Paid in two parts, agreed with the head');
      expect(bill.hoursPurchased?.toFixed(2)).toBe('24.00');
      expect(bill.creatorName).toBe(`seller-${run}@it.test`);

      const cleared = await bills.update(bill.id, { reason: 'Notes no longer apply', notes: '' }, seller);
      expect(cleared.notes).toBeNull();

      const ids = async (q: Parameters<BillService['list']>[0]) => (await bills.list({ limit: 100, ...q }, exec)).data.map((b) => b.id);
      const today = new Date();
      const local = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      expect(await ids({ product, from: local, to: local })).toEqual([bill.id]);
      expect(await ids({ product, to: '2020-01-01' })).toEqual([]);
      expect(await ids({ product, billType: 'RECURRING_TUITION' })).toEqual([]);
      expect(await ids({ product, createdBy: seller })).toEqual([bill.id]);
      expect(await ids({ product, createdBy: exec })).toEqual([]);
      expect(await ids({ product, search: 'Parent' })).toEqual([bill.id]);
      await expect(bills.list({ from: '2026-12-02', to: '2026-12-01' }, exec)).rejects.toThrow(/after the end/);

      const options = await bills.filterOptions(exec);
      expect(options.products).toContain(product);
      expect(options.creators.map((c) => c.id)).toContain(seller);
      // Someone who sees only their own bills gets only their own products.
      const other = await newUser('opts', ['finance.bill.create.sales']);
      expect((await bills.filterOptions(other)).products).not.toContain(product);
    });
  });

  describe('receipts', () => {
    it('carry the payment details, follow bill visibility, are searchable, go void on reversal and print', async () => {
      const receipts = new ReceiptService(prisma, bills);
      const bill = await bills.create(billDto(), seller);
      const sub = await income.submit(bill.id, { amountReceived: '300.00', paymentDate: TODAY, paymentMethod: 'UPI', receivedInto: 'BANK', transactionReference: `RCT-REF-${run}`, idempotencyKey: `${run}-rct` }, seller);
      const { receipt, collection } = await income.verify(sub.id, { accountId: aed }, exec);

      const view = await receipts.get(receipt.id, seller);
      expect(view.status).toBe('GENERATED');
      expect(view.bill.businessId).toBe(bill.businessId);
      expect(view.payment.method).toBe('UPI');
      expect(view.payment.transactionReference).toBe(`RCT-REF-${run}`);
      expect(view.payment.verifiedAt).toBeTruthy();
      expect(view.payment.verifiedByName).toBe(`exec-${run}@it.test`);
      expect(view.parentName).toBe('Parent');
      await expect(receipts.get(receipt.id, outsider)).rejects.toBeInstanceOf(NotFoundException);

      const ids = async (q: Parameters<ReceiptService['list']>[0], who = exec) => (await receipts.list({ limit: 100, ...q }, who)).data.map((r) => r.id);
      expect(await ids({ search: `RCT-REF-${run}` })).toEqual([receipt.id]);
      expect(await ids({ search: bill.businessId })).toEqual([receipt.id]);
      expect(await ids({ search: bill.businessId }, outsider)).toEqual([]);
      expect(await ids({ search: bill.businessId, department: 'ACADEMICS' })).toEqual([]);
      expect(await ids({ search: bill.businessId, status: 'VOID' })).toEqual([]);

      const pdf = await renderReceiptPdf(view);
      expect(pdf.subarray(0, 4).toString()).toBe('%PDF');

      await income.reverseCollection(collection.id, { reason: 'Bank returned it' }, manager);
      expect((await receipts.get(receipt.id, seller)).status).toBe('VOID');
      expect(await ids({ search: bill.businessId, status: 'VOID' })).toEqual([receipt.id]);
    });
  });

  describe('payments list', () => {
    it('records bank or cash, and filters by status, submitter, verifier and search', async () => {
      const bill = await bills.create(billDto(), seller);
      const cash = await income.submit(bill.id, { amountReceived: '100.00', paymentDate: TODAY, paymentMethod: 'Cash', receivedInto: 'CASH', transactionReference: `CASH-${run}`, idempotencyKey: `${run}-cash` }, seller);
      expect(cash.receivedInto).toBe('CASH');
      const bank = await submit(bill.id, '200.00');
      await income.verify(bank.id, { accountId: aed }, exec);

      type Row = { id: string; submittedByName: string; verifiedByName: string | null };
      const rows = async (q: Parameters<PaymentVerificationService['list']>[0]) => (await income.list({ limit: 100, search: bill.businessId, ...q })).data as Row[];
      expect((await rows({ status: 'ALL' })).map((r) => r.id).sort()).toEqual([cash.id, bank.id].sort());
      expect((await rows({ status: 'VERIFIED' })).map((r) => r.id)).toEqual([bank.id]);
      expect((await rows({ status: 'ALL', receivedInto: 'CASH' })).map((r) => r.id)).toEqual([cash.id]);
      expect((await rows({ status: 'ALL', verifiedBy: exec })).map((r) => r.id)).toEqual([bank.id]);
      expect((await rows({ status: 'ALL', submittedBy: exec }))).toEqual([]);
      const verified = (await rows({ status: 'VERIFIED' }))[0];
      expect(verified.submittedByName).toBe(`seller-${run}@it.test`);
      expect(verified.verifiedByName).toBe(`exec-${run}@it.test`);
      expect((await rows({ status: 'ALL', search: `CASH-${run}` })).map((r) => r.id)).toEqual([cash.id]);
    });
  });

  describe('student scope', () => {
    it('lets a counsellor find and bill only students of leads assigned to them', async () => {
      const found = await bills.searchStudents('Ayaan', seller);
      expect(found.map((s) => s.id)).toContain(studentId);
      expect(found[0].parentName).toBe('Parent');

      const other = await newUser('other-seller', ['finance.bill.create.sales']);
      expect(await bills.searchStudents('Ayaan', other)).toHaveLength(0);
      await expect(bills.create(billDto(), other)).rejects.toBeInstanceOf(NotFoundException);
      await expect(bills.searchStudents('Ayaan', outsider)).rejects.toBeInstanceOf(ForbiddenException);
      expect(await bills.searchStudents('A', seller)).toHaveLength(0); // too short to search
    });

    it('lets a Mentor find and bill only the students assigned to them', async () => {
      const mentor = await newUser('mentor', ['finance.bill.create.academics']);
      const otherMentor = await newUser('other-mentor', ['finance.bill.create.academics']);
      const { leadId } = await prisma.student.findUniqueOrThrow({ where: { id: studentId } });
      const mine = await prisma.student.create({ data: { businessId: `STU-${run}-m`, leadId, firstName: 'Ayaan' } });
      const handover = await prisma.enrollmentHandover.create({
        data: { leadId, studentId: mine.id, sourceSnapshot: {}, transferredFields: [], missingFields: [], triggeredByUserId: seller },
      });
      await prisma.mentoringActivation.create({ data: { leadId, studentId: mine.id, handoverId: handover.id, status: 'ACTIVATED', currentMentorUserId: mentor } });

      expect((await bills.searchStudents('Ayaan', mentor)).map((s) => s.id)).toEqual([mine.id]);
      expect(await bills.searchStudents('Ayaan', otherMentor)).toHaveLength(0);
      await expect(bills.billableStudent(studentId, mentor)).rejects.toBeInstanceOf(NotFoundException);
      await expect(bills.quotationPriceFor(studentId, mentor)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('verifying payments', () => {
    it('creates the collection, posts to the ledger, issues a receipt, updates the bill and credits sales target', async () => {
      const bill = await bills.create(billDto(), seller);
      const before = Number((await accounts.get(aed)).balance);

      const sub = await submit(bill.id, '600.00');
      expect(await findInQueue(sub.id)).toBeDefined();
      // Nothing counts until verified
      expect(Number((await accounts.get(aed)).balance)).toBe(before);
      expect((await bills.get(bill.id, seller)).paymentStatus).toBe('UNPAID');

      const result = await income.verify(sub.id, { accountId: aed }, exec);
      expect(result.collection.amount.toFixed(2)).toBe('600.00');
      expect(result.receipt.isValid).toBe(true);
      expect(Number((await accounts.get(aed)).balance)).toBe(before + 600);

      const after = await bills.get(bill.id, seller);
      expect(after.paymentStatus).toBe('PARTIALLY_PAID');
      expect(after.amountPaid.toFixed(2)).toBe('600.00');
      expect(after.outstanding.toFixed(2)).toBe('500.00');

      const entry = await prisma.ledgerEntry.findUniqueOrThrow({ where: { id: result.collection.ledgerEntryId } });
      expect(entry.sourceModule).toBe('INCOME');
      expect(entry.direction).toBe('MONEY_IN');
      // Registration fee (200) earns no credit: 600 paid -> 400 credited to the lead owner
      expect(await creditFor(bill.id)).toBe('400.00');

      // Pay the rest: bill is Paid and total credit is capped at total minus registration fee (900)
      const rest = await submit(bill.id, '500.00');
      await income.verify(rest.id, { accountId: aed }, exec);
      expect((await bills.get(bill.id, seller)).paymentStatus).toBe('PAID');
      expect(await creditFor(bill.id)).toBe('900.00');
    });

    it('credits a rupee payment to the INR target only, and the migration restores the same credits', async () => {
      const targets = new SalesTargetService(prisma, { recordInTx: jest.fn() } as never);
      const [year, month] = TODAY.split('-').map(Number);
      await targets.setTarget({ userId: seller, periodYear: year, periodMonth: month, targetType: 'REVENUE_AED', targetValue: 1000, targetValueInr: 50000 }, exec);
      const before = await targets.getProgress(seller, month, year);

      // 2,000 registration fee, which is paid first and never counts, and 10,000 tuition.
      const bill = await bills.create(billDto({ currency: 'INR', discountAmount: undefined, confirmDuplicate: true, lineItems: [{ type: 'REGISTRATION_FEE', description: 'Fee', quantity: 1, unitAmount: '2000.00' }, { type: 'TUITION', description: 'Dec', quantity: 1, unitAmount: '10000.00' }] }), seller);
      for (const amount of ['1500.00', '4500.00', '6000.00']) await income.verify((await submit(bill.id, amount)).id, { accountId: inr }, exec);

      const after = await targets.getProgress(seller, month, year);
      expect(after.actual).toBe(before.actual);
      expect(after.inr).toMatchObject({ target: 50000, actual: 10000, progress: 0.2 });

      const credits = async () =>
        (await prisma.targetCreditLedger.findMany({ where: { invoiceId: bill.id }, orderBy: { amount: 'asc' } })).map((c) => [c.collectionId, c.amount.toFixed(2), c.currency, c.salesOwnerId, c.transactionType]);
      const made = await credits();
      expect(made.map((c) => c[1])).toEqual(['4000.00', '6000.00']);
      await prisma.targetCreditLedger.deleteMany({ where: { invoiceId: bill.id } });
      const sql = readFileSync(join(process.cwd(), 'prisma/migrations/20261230100000_rupee_prices_and_targets/migration.sql'), 'utf8');
      await prisma.$executeRawUnsafe(sql.slice(sql.indexOf('INSERT INTO "target_credit_ledger"')));
      expect(await credits()).toEqual(made);
    });

    it('lets only one of two simultaneous verifications through', async () => {
      const bill = await bills.create(billDto(), seller);
      const sub = await submit(bill.id, '300.00');
      const results = await Promise.allSettled([income.verify(sub.id, { accountId: aed }, exec), income.verify(sub.id, { accountId: aed }, exec)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await prisma.collection.count({ where: { invoiceId: bill.id } })).toBe(1);
      expect((await bills.get(bill.id, seller)).amountPaid.toFixed(2)).toBe('300.00');
    });

    it('never lets verified money exceed the bill, even with two pending submissions', async () => {
      const bill = await bills.create(billDto(), seller);
      const a = await submit(bill.id, '700.00');
      // Sent twice before the check on waiting payments existed: such rows are still in the queue.
      const copy = await prisma.paymentSubmission.findUniqueOrThrow({ where: { id: a.id } });
      const b = await prisma.paymentSubmission.create({ data: { ...copy, id: undefined, businessId: `SUB-${run}-dup`, idempotencyKey: `${run}-dup` } });
      await income.verify(a.id, { accountId: aed }, exec);
      await expect(income.verify(b.id, { accountId: aed }, exec)).rejects.toThrow(/Only 400.00 is still owed/);
      // The failed verification left the submission untouched, so Finance can return it
      expect((await prisma.paymentSubmission.findUniqueOrThrow({ where: { id: b.id } })).verification).toBe('PENDING_VERIFICATION');
      await expect(submit(bill.id, '900.00')).rejects.toThrow(/still owed/);
    });

    it('refuses a payment that the ones already waiting cover', async () => {
      const bill = await bills.create(billDto(), seller);
      const first = await submit(bill.id, '1100.00');
      await expect(submit(bill.id, '1100.00')).rejects.toThrow(new RegExp(`already waiting for Finance on this bill \\(${first.businessId}\\)\\. Nothing more`));
      expect(await prisma.paymentSubmission.count({ where: { invoiceId: bill.id } })).toBe(1);

      // Once rejected it no longer waits, so the real payment can be sent
      await income.reject(first.id, 'Wrong student', exec);
      const again = await submit(bill.id, '1100.00');
      await income.verify(again.id, { accountId: aed }, exec);
      await expect(submit(bill.id, '1100.00')).rejects.toThrow(/still owed/);
    });

    it('still takes a second part payment, up to what is not waiting yet', async () => {
      const bill = await bills.create(billDto(), seller);
      await submit(bill.id, '700.00');
      await expect(submit(bill.id, '700.00')).rejects.toThrow(/Only AED 400\.00 more can be sent/);
      await expect(submit(bill.id, '400.00')).resolves.toBeDefined();
    });

    it('takes only one of two payments sent at the same moment', async () => {
      const bill = await bills.create(billDto(), seller);
      const results = await Promise.allSettled([submit(bill.id, '1100.00'), submit(bill.id, '1100.00')]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await prisma.paymentSubmission.count({ where: { invoiceId: bill.id } })).toBe(1);
    });

    it('a returned payment cannot be sent again once another one covers the bill', async () => {
      const bill = await bills.create(billDto(), seller);
      const returned = await submit(bill.id, '1100.00');
      await income.returnToSubmitter(returned.id, 'Wrong reference', exec);
      await income.submit(bill.id, { amountReceived: '1100.00', paymentDate: TODAY, paymentMethod: 'Cash', receivedInto: 'CASH' as const, transactionReference: `TX-${++seq}`, idempotencyKey: `${run}-${++seq}`, confirmDuplicate: true }, seller);
      const fix = { amountReceived: '1100.00', paymentDate: TODAY, paymentMethod: 'UPI', receivedInto: 'BANK' as const, transactionReference: 'FIXED' };
      await expect(income.resubmit(returned.id, fix, seller)).rejects.toThrow(/already waiting for Finance/);
    });

    it('requires proof, a different verifier, a matching-currency active account', async () => {
      const bill = await bills.create(billDto(), seller);
      await expect(
        income.submit(bill.id, { amountReceived: '100.00', paymentDate: TODAY, paymentMethod: 'Cash', receivedInto: 'CASH' as const, idempotencyKey: `${run}-nop` }, seller),
      ).rejects.toThrow(/proof/);

      const sub = await submit(bill.id, '100.00');
      await expect(income.verify(sub.id, { accountId: aed }, seller)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(income.verify(sub.id, { accountId: inr }, exec)).rejects.toThrow(/choose a AED account/);
      expect(await prisma.collection.count({ where: { invoiceId: bill.id } })).toBe(0);
    });

    it('is idempotent on retry and refuses a reused key for a different payment', async () => {
      const bill = await bills.create(billDto(), seller);
      const dto = { amountReceived: '50.00', paymentDate: TODAY, paymentMethod: 'UPI', receivedInto: 'BANK' as const, transactionReference: 'UPI-1', idempotencyKey: `${run}-idem` };
      const first = await income.submit(bill.id, dto, seller);
      expect((await income.submit(bill.id, dto, seller)).id).toBe(first.id);
      await expect(income.submit(bill.id, { ...dto, amountReceived: '60.00' }, seller)).rejects.toBeInstanceOf(ConflictException);
    });

    it('supports return, correction and resubmission by the submitter only', async () => {
      const bill = await bills.create(billDto(), seller);
      const sub = await submit(bill.id, '100.00');
      await income.returnToSubmitter(sub.id, 'Reference is missing a digit', exec);
      await expect(income.verify(sub.id, { accountId: aed }, exec)).rejects.toBeInstanceOf(ConflictException);

      await expect(
        income.resubmit(sub.id, { amountReceived: '100.00', paymentDate: TODAY, paymentMethod: 'UPI', receivedInto: 'BANK' as const, transactionReference: 'FIXED' }, outsider),
      ).rejects.toBeInstanceOf(ForbiddenException);
      const again = await income.resubmit(sub.id, { amountReceived: '100.00', paymentDate: TODAY, paymentMethod: 'UPI', receivedInto: 'BANK' as const, transactionReference: 'FIXED' }, seller);
      expect(again.verification).toBe('PENDING_VERIFICATION');
      await expect(income.verify(sub.id, { accountId: aed }, exec)).resolves.toBeDefined();
    });

    it('asks Finance to re-check when the bill changed after submission', async () => {
      const bill = await bills.create(billDto(), seller);
      const sub = await submit(bill.id, '100.00');
      await bills.update(bill.id, { reason: 'Fee correction', discountAmount: '150.00' }, seller);

      expect((await findInQueue(sub.id))?.billChanged).toBe(true);
      await expect(income.verify(sub.id, { accountId: aed }, exec)).rejects.toThrow(/edited after/);
      await expect(income.verify(sub.id, { accountId: aed, confirmBillChange: true }, exec)).resolves.toBeDefined();
    });
  });

  describe('corrections', () => {
    it('reversing a collection restores the bill, voids the receipt, reverses the ledger and takes back credit', async () => {
      const bill = await bills.create(billDto(), seller);
      const sub = await submit(bill.id, '600.00');
      const { collection, receipt } = await income.verify(sub.id, { accountId: aed }, exec);
      const balanceAfterPayment = (await accounts.get(aed)).balance;

      await income.reverseCollection(collection.id, { reason: 'Bounced transfer' }, manager);

      const after = await bills.get(bill.id, seller);
      expect(after.amountPaid.toFixed(2)).toBe('0.00');
      expect(after.paymentStatus).toBe('UNPAID');
      expect((await prisma.receipt.findUniqueOrThrow({ where: { id: receipt.id } })).isValid).toBe(false);
      expect(Number((await accounts.get(aed)).balance)).toBe(Number(balanceAfterPayment) - 600);
      expect(await creditFor(bill.id)).toBe('0.00');
      await expect(income.reverseCollection(collection.id, { reason: 'again' }, manager)).rejects.toBeInstanceOf(ConflictException);

      // The bill can be paid again afterwards, and credit is awarded again
      const retry = await submit(bill.id, '600.00');
      await income.verify(retry.id, { accountId: aed }, exec);
      expect(await creditFor(bill.id)).toBe('400.00');
    });

    it('cancelling needs no verified or pending payments, and a cancelled bill takes no payments', async () => {
      const paid = await bills.create(billDto(), seller);
      const sub = await submit(paid.id, '100.00');
      await expect(bills.cancel(paid.id, { reason: 'Customer left' }, manager)).rejects.toThrow(/waiting to be verified/);
      await income.verify(sub.id, { accountId: aed }, exec);
      await expect(bills.cancel(paid.id, { reason: 'Customer left' }, manager)).rejects.toThrow(/verified payments/);

      const unpaid = await bills.create(billDto(), seller);
      const cancelled = await bills.cancel(unpaid.id, { reason: 'Duplicate' }, manager);
      expect(cancelled.paymentStatus).toBe('CANCELLED');
      await expect(submit(unpaid.id, '10.00')).rejects.toThrow(/cancelled/);
      await expect(bills.update(unpaid.id, { reason: 'x', dueDate: '2099-02-01' }, seller)).rejects.toThrow(/cancelled/);
    });
  });

  describe('database protection', () => {
    it('refuses edits to a collection and to a verified submission, and deletes of either', async () => {
      const bill = await bills.create(billDto(), seller);
      const sub = await submit(bill.id, '100.00');
      const { collection } = await income.verify(sub.id, { accountId: aed }, exec);

      await expect(prisma.collection.update({ where: { id: collection.id }, data: { amount: 1 } })).rejects.toThrow(/immutable/);
      await expect(prisma.collection.delete({ where: { id: collection.id } })).rejects.toThrow(/cannot be deleted/);
      await expect(prisma.paymentSubmission.update({ where: { id: sub.id }, data: { amountReceived: 1 } })).rejects.toThrow(/verified payment submission/);
      await expect(prisma.paymentSubmission.delete({ where: { id: sub.id } })).rejects.toThrow(/cannot be deleted/);
    });
  });

  describe('bill PDF', () => {
    it('renders a PDF for a bill with a payment, using the same visibility as the bill', async () => {
      const bill = await bills.create(billDto(), seller);
      const sub = await submit(bill.id, '300.00');
      await income.verify(sub.id, { accountId: aed }, exec);
      const detail = await bills.get(bill.id, seller);
      const buffer = await renderBillPdf(detail);
      expect(buffer.subarray(0, 4).toString()).toBe('%PDF');
      expect(buffer.length).toBeGreaterThan(1000);
      await expect(bills.get(bill.id, outsider)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('the same thing entered twice', () => {
    const asked = { response: expect.objectContaining({ code: 'POSSIBLE_DUPLICATE' }) };
    const pay = (billId: string, amount: string, over: Record<string, unknown> = {}) =>
      income.submit(billId, { amountReceived: amount, paymentDate: TODAY, paymentMethod: 'Bank transfer', receivedInto: 'BANK' as const, transactionReference: `P-${run}-${++seq}`, idempotencyKey: `${run}-${++seq}`, ...over }, seller);
    const newStudent = async () => {
      const first = await prisma.student.findUniqueOrThrow({ where: { id: studentId } });
      return (await prisma.student.create({ data: { businessId: `STU-${run}-${++seq}`, leadId: first.leadId, firstName: 'Dup' } })).id;
    };

    it('refuses the same bank reference on the same bill, even when confirmed, but not on another bill', async () => {
      const [a, b] = [await bills.create(billDto(), seller), await bills.create(billDto(), seller)];
      const ref = `TX 77-${run}`;
      await pay(a.id, '400.00', { transactionReference: ref });
      await expect(pay(a.id, '300.00', { transactionReference: ref.replace(/[ -]/g, '').toLowerCase(), confirmDuplicate: true })).rejects.toThrow(/already has the reference/);
      await expect(pay(b.id, '300.00', { transactionReference: ref })).resolves.toBeDefined();
    });

    it('asks about an equal part payment, takes it once confirmed, and warns Finance', async () => {
      const bill = await bills.create(billDto(), seller);
      const first = await pay(bill.id, '400.00');
      await expect(pay(bill.id, '400.00')).rejects.toMatchObject(asked);
      const second = await pay(bill.id, '400.00', { confirmDuplicate: true });
      const other = await pay(bill.id, '100.00');
      const row = async (id: string) => (await income.list({ status: 'PENDING_VERIFICATION', search: id })).data[0];
      expect((await row(second.businessId)).samePayment).toEqual([first.businessId]);
      expect((await row(other.businessId)).samePayment).toEqual([]);
    });

    it('takes "cash" twice as a reference, and asks about the same proof', async () => {
      const bill = await bills.create(billDto(), seller);
      await pay(bill.id, '100.00', { transactionReference: 'cash', evidenceUrl: 'https://x.test/a.png' });
      await expect(pay(bill.id, '150.00', { transactionReference: 'cash' })).resolves.toBeDefined();
      await expect(pay(bill.id, '170.00', { evidenceUrl: 'https://x.test/a.png' })).rejects.toMatchObject(asked);
    });

    it('lets a rejected or reversed payment be entered again, and points to one that was sent back', async () => {
      const bill = await bills.create(billDto(), seller);
      const ref = { transactionReference: `AGAIN-1${run}` };
      const rejected = await pay(bill.id, '400.00', ref);
      await income.reject(rejected.id, 'Wrong bill', exec);
      const kept = await pay(bill.id, '400.00', ref);
      const done = await income.verify(kept.id, { accountId: aed }, exec);
      await expect(pay(bill.id, '100.00', ref)).rejects.toThrow(/already has the reference/);
      await income.reverseCollection(done.collection.id, { reason: 'Wrong amount' }, manager);
      const back = await pay(bill.id, '400.00', ref);
      await income.returnToSubmitter(back.id, 'Add the proof', exec);
      await expect(pay(bill.id, '400.00', ref)).rejects.toThrow(/correct that one instead/);
      const { idempotencyKey: _k, ...same } = { amountReceived: '400.00', paymentDate: TODAY, paymentMethod: 'Bank transfer', receivedInto: 'BANK' as const, ...ref, idempotencyKey: '' };
      await expect(income.resubmit(back.id, same, seller)).resolves.toBeDefined();
    });

    it('takes only one when two people send the same payment at once', async () => {
      const bill = await bills.create(billDto(), seller);
      const results = await Promise.allSettled([pay(bill.id, '400.00'), pay(bill.id, '400.00')]);
      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    });

    it('asks before a second first sale, a second bill for the month, and the same extra hours', async () => {
      const student = await newStudent();
      const make = (over: Partial<CreateBillDto>) => bills.create(billDto({ studentId: student, confirmDuplicate: undefined, ...over }), seller);
      const sale = await make({});
      await expect(make({})).rejects.toMatchObject(asked);
      await bills.cancel(sale.id, { reason: 'Wrong plan' }, manager);
      await expect(make({})).resolves.toBeDefined();

      const monthly = { billType: 'RECURRING_TUITION' as const, billingMonth: '2027-03', hoursPurchased: '8' };
      await make(monthly);
      await expect(make(monthly)).rejects.toMatchObject(asked);
      await expect(make({ ...monthly, confirmDuplicate: true })).resolves.toBeDefined();
      await expect(make({ ...monthly, billingMonth: '2027-04' })).resolves.toBeDefined();
      await expect(make({ ...monthly, billingMonth: TODAY.slice(0, 7) })).rejects.toMatchObject(asked);

      const extra = { billType: 'ADDITIONAL_HOURS' as const, hoursPurchased: '2' };
      await make(extra);
      await expect(make(extra)).rejects.toMatchObject(asked);
      await expect(make({ ...extra, hoursPurchased: '3', discountAmount: '50.00' })).resolves.toBeDefined();
      await expect(bills.create(billDto({ studentId: await newStudent(), confirmDuplicate: undefined }), seller)).resolves.toBeDefined();
    });
  });

  describe('amounts recorded before the bill', () => {
    const open = (amount: number, currency: 'AED' | 'INR' = 'AED') =>
      prisma.unbilledOutstanding.create({ data: { businessId: `UNB-${run}-${++seq}`, studentId, amount, currency, reason: 'Extra class', responsibleDepartment: 'SALES', identifiedAt: new Date(TODAY), createdBy: exec } });
    const state = (id: string) => prisma.unbilledOutstanding.findUniqueOrThrow({ where: { id }, select: { status: true, billedInvoiceId: true } });

    it('leave Receivables with the bill that charges them, and come back when it is cancelled', async () => {
      const [a, b] = [await open(300), await open(200)];
      expect((await bills.openUnbilled(studentId, seller)).map((u) => u.id)).toEqual(expect.arrayContaining([a.id, b.id]));
      const canceller = await newUser('canceller', ['finance.bill.create.sales', 'finance.bill.read.sales', 'finance.bill.cancel']);
      const bill = await bills.create(billDto({ coversUnbilledIds: [a.id] }), canceller);
      expect(await state(a.id)).toEqual({ status: 'BILLED', billedInvoiceId: bill.id });
      expect((await state(b.id)).status).toBe('OPEN');
      await expect(bills.create(billDto({ coversUnbilledIds: [a.id] }), canceller)).rejects.toBeInstanceOf(ConflictException);
      await bills.cancel(bill.id, { reason: 'Wrong month' }, canceller);
      expect(await state(a.id)).toEqual({ status: 'OPEN', billedInvoiceId: null });
    });

    it('make no bill when it is too small or in another currency', async () => {
      const [big, inrOne] = [await open(5000), await open(10, 'INR')];
      const before = await prisma.invoice.count({ where: { studentId } });
      await expect(bills.create(billDto({ coversUnbilledIds: [big.id] }), seller)).rejects.toThrow(/less than the 5000.00 AED/);
      await expect(bills.create(billDto({ coversUnbilledIds: [inrOne.id] }), seller)).rejects.toBeInstanceOf(ConflictException);
      expect(await prisma.invoice.count({ where: { studentId } })).toBe(before);
      expect((await state(big.id)).status).toBe('OPEN');
    });
  });
});
