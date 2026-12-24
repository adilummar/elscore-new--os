/**
 * Refund integration tests against a REAL PostgreSQL database.
 * Skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts for how to run).
 */
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';

import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { AccountService } from '../cash-bank/account.service';
import { ExchangeRateService } from '../cash-bank/exchange-rate.service';
import { LedgerService } from '../cash-bank/ledger.service';
import { ExpenseService } from '../expenses/expense.service';
import { BillService } from '../income/bill.service';
import { PaymentVerificationService } from '../income/payment-verification.service';

import { RefundsService } from './refunds.service';

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Refunds (real database)', () => {
  let prisma: PrismaService;
  let bills: BillService;
  let income: PaymentVerificationService;
  let accounts: AccountService;
  let expenses: ExpenseService;
  let refunds: RefundsService;

  const run = Date.now().toString(36) + 'f';
  const perms: Record<string, string[]> = {};
  let seller: string;
  let exec: string;
  let manager: string;
  let studentId: string;
  let aed: string;
  let seq = 0;
  const TODAY = new Date().toISOString().slice(0, 10);

  const newUser = async (label: string, p: string[]) => {
    const u = await prisma.user.create({ data: { email: `${label}-${run}@it.test`, passwordHash: 'x' } });
    perms[u.id] = p;
    return u.id;
  };

  /** A bill of 1000.00 paid in full, giving one verified 1000.00 collection. */
  async function paidCollection() {
    const bill = await bills.create(
      {
        studentId,
        confirmDuplicate: true, // one student carries every bill here
        department: 'SALES',
        billType: 'NEW_SALE',
        productName: `Package ${++seq}`,
        currency: 'AED',
        dueDate: '2099-01-01',
        lineItems: [{ type: 'TUITION', description: '10 hours', quantity: 1, unitAmount: '1000.00' }],
      },
      seller,
    );
    const sub = await income.submit(bill.id, { amountReceived: '1000.00', paymentDate: TODAY, paymentMethod: 'Bank transfer', receivedInto: 'BANK' as const, transactionReference: `TX-${++seq}`, idempotencyKey: `${run}-${++seq}` }, seller);
    const { collection } = await income.verify(sub.id, { accountId: aed }, exec);
    return { bill, collection };
  }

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
    expenses = new ExpenseService(prisma, ids, audit, ledger, rbac);
    refunds = new RefundsService(prisma, ids, audit, expenses);

    seller = await newUser('seller', ['finance.bill.create.sales', 'finance.submission.create']);
    exec = await newUser('exec', ['finance.bill.read.all', 'finance.submission.read', 'finance.submission.verify', 'finance.refund.request', 'finance.expense.pay', 'finance.expense.read']);
    manager = await newUser('manager', ['finance.bill.read.all', 'finance.collection.reverse', 'finance.refund.decide', 'finance.expense.read', 'finance.expense.pay', 'finance.expense.approve']);

    const lead = await prisma.lead.create({
      data: { businessId: `LED-${run}`, firstName: 'Parent', primaryPhone: `+971${Date.now()}`, source: 'GOOGLE', creationChannel: 'SALES_HEAD', createdByUserId: seller, assignedToUserId: seller },
    });
    studentId = (await prisma.student.create({ data: { businessId: `STU-${run}`, leadId: lead.id, firstName: 'Zayan' } })).id;
    aed = (await accounts.create({ name: `RFD ${run} AED`, currency: 'AED', type: 'BANK', openingBalance: '0.00', openingBalanceDate: '2026-01-01' }, exec)).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('cannot refund more than was collected, counting refunds already asked for', async () => {
    const { collection } = await paidCollection();
    await expect(refunds.request({ collectionId: collection.id, amount: '1000.01', reason: 'Too much' }, exec)).rejects.toBeInstanceOf(BadRequestException);
    await refunds.request({ collectionId: collection.id, amount: '700.00', reason: 'Course not started' }, exec);
    await expect(refunds.request({ collectionId: collection.id, amount: '400.00', reason: 'More' }, exec)).rejects.toThrow(/Only 300.00 AED/);
    await expect(refunds.request({ collectionId: collection.id, amount: '300.00', reason: 'The rest' }, exec)).resolves.toBeDefined();
  });

  it('is decided by someone else; approving creates a verified, approved expense that is paid through Expenses', async () => {
    const { collection } = await paidCollection();
    const asked = await refunds.request({ collectionId: collection.id, amount: '250.00', reason: 'Withdrew in week one' }, exec);
    expect(asked.status).toBe('REQUESTED');
    await expect(refunds.decide(asked.id, { approve: true }, exec)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(refunds.decide(asked.id, { approve: false }, manager)).rejects.toThrow(/why/);

    const before = Number((await accounts.get(aed)).balance);
    const approved = await refunds.decide(asked.id, { approve: true }, manager);
    expect(approved.status).toBe('APPROVED');
    expect(approved.expense?.paymentStatus).toBe('UNPAID');

    const expense = await prisma.expense.findUniqueOrThrow({ where: { id: approved.expense!.id } });
    expect(expense.category).toBe('REFUNDS');
    expect(expense.verification).toBe('VERIFIED');
    expect(expense.approvedBy).toBe(manager);
    expect(expense.createdBy).toBe(exec);
    expect(expense.amount.toFixed(2)).toBe('250.00');

    await expenses.pay(expense.id, { accountId: aed, amount: '250.00', paidAt: TODAY, method: 'Bank transfer', idempotencyKey: `${run}-pay-${++seq}` }, exec);
    expect(Number((await accounts.get(aed)).balance)).toBe(before - 250);
    expect((await refunds.get(asked.id)).expense?.paymentStatus).toBe('PAID');

    await expect(refunds.decide(asked.id, { approve: true }, manager)).rejects.toBeInstanceOf(ConflictException);
  });

  it('can be rejected with a note or withdrawn by the requester, and then frees the amount', async () => {
    const { collection } = await paidCollection();
    const a = await refunds.request({ collectionId: collection.id, amount: '1000.00', reason: 'Full refund' }, exec);
    const rejected = await refunds.decide(a.id, { approve: false, note: 'Within the trial period, no refund' }, manager);
    expect(rejected.status).toBe('REJECTED');
    const b = await refunds.request({ collectionId: collection.id, amount: '1000.00', reason: 'Asking again' }, exec);
    await expect(refunds.cancel(b.id, manager)).rejects.toBeInstanceOf(ForbiddenException);
    expect((await refunds.cancel(b.id, exec)).status).toBe('CANCELLED');
    await expect(refunds.request({ collectionId: collection.id, amount: '1000.00', reason: 'Third time' }, exec)).resolves.toBeDefined();
  });

  it('blocks reversing a collection that has a live refund, and refunding one that was reversed', async () => {
    const { collection } = await paidCollection();
    const r = await refunds.request({ collectionId: collection.id, amount: '100.00', reason: 'Goodwill' }, exec);
    await expect(income.reverseCollection(collection.id, { reason: 'Bounced' }, manager)).rejects.toThrow(/refund/);
    await refunds.cancel(r.id, exec);
    await income.reverseCollection(collection.id, { reason: 'Bounced' }, manager);
    await expect(refunds.request({ collectionId: collection.id, amount: '100.00', reason: 'Too late' }, exec)).rejects.toThrow(/reversed/);
  });

  it('never refunds registration fees, across all payments of a bill', async () => {
    const bill = await bills.create(
      {
        studentId,
        confirmDuplicate: true, // one student carries every bill here
        department: 'SALES',
        billType: 'NEW_SALE',
        productName: `Package ${++seq}`,
        currency: 'AED',
        dueDate: '2099-01-01',
        lineItems: [
          { type: 'REGISTRATION_FEE', description: 'Registration', quantity: 1, unitAmount: '200.00' },
          { type: 'TUITION', description: '10 hours', quantity: 1, unitAmount: '1000.00' },
        ],
      },
      seller,
    );
    const pay = async (amount: string) => {
      const sub = await income.submit(bill.id, { amountReceived: amount, paymentDate: TODAY, paymentMethod: 'Bank transfer', receivedInto: 'BANK' as const, transactionReference: `TX-${++seq}`, idempotencyKey: `${run}-${++seq}`, confirmDuplicate: true }, seller);
      return (await income.verify(sub.id, { accountId: aed }, exec)).collection;
    };
    const first = await pay('600.00');
    const second = await pay('600.00');
    await refunds.request({ collectionId: first.id, amount: '600.00', reason: 'Left' }, exec);
    // 1200 paid, 200 of it registration: only 400 more can come back, even though the second payment was 600.
    await expect(refunds.request({ collectionId: second.id, amount: '500.00', reason: 'Left' }, exec)).rejects.toThrow(/Registration fees are not refundable. Only 400.00/);
    await expect(refunds.request({ collectionId: second.id, amount: '400.00', reason: 'Left' }, exec)).resolves.toBeDefined();
  });

  it('is protected by the database: decided refunds cannot change or be deleted', async () => {
    const { collection } = await paidCollection();
    const r = await refunds.request({ collectionId: collection.id, amount: '50.00', reason: 'Small' }, exec);
    await expect(prisma.collectionRefund.update({ where: { id: r.id }, data: { amount: 1 } })).rejects.toThrow(/immutable/);
    await refunds.decide(r.id, { approve: false, note: 'No' }, manager);
    await expect(prisma.collectionRefund.update({ where: { id: r.id }, data: { reason: 'edited' } })).rejects.toThrow(/cannot be changed/);
    await expect(prisma.collectionRefund.delete({ where: { id: r.id } })).rejects.toThrow(/cannot be deleted/);
  });
});
