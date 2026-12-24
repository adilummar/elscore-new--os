/**
 * Expense integration tests against a REAL PostgreSQL database.
 * Skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts for how to run).
 * Audit is stubbed (audit rows reference users); permissions come from a lookup table.
 */
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { AccountService } from '../cash-bank/account.service';
import { ExchangeRateService } from '../cash-bank/exchange-rate.service';
import { LedgerService } from '../cash-bank/ledger.service';

import { CreateExpenseDto } from './dto/expenses.dto';
import { ExpenseService } from './expense.service';

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Expenses (real database)', () => {
  let prisma: PrismaService;
  let expenses: ExpenseService;
  let accounts: AccountService;

  const run = Date.now().toString(36) + 'e';
  const perms: Record<string, string[]> = {};
  let recorder: string;
  let verifier: string;
  let manager: string;
  let marketer: string;
  let outsider: string;
  let aed: string;
  let inr: string;
  let seq = 0;
  const TODAY = new Date().toISOString().slice(0, 10);

  const newUser = async (label: string, p: string[]) => {
    const u = await prisma.user.create({ data: { email: `${label}-${run}@it.test`, passwordHash: 'x' } });
    perms[u.id] = p;
    return u.id;
  };

  const dto = (over: Partial<CreateExpenseDto> = {}): CreateExpenseDto => ({
    expenseDate: TODAY,
    department: 'ADMINISTRATION',
    category: 'OFFICE',
    description: `Office rent ${++seq}`,
    payeeName: 'Landlord LLC',
    amount: '1000.00',
    currency: 'AED',
    confirmDuplicate: true, // the tests record the same expense many times on purpose
    ...over,
  });

  const verified = async (over: Partial<CreateExpenseDto> = {}) => {
    const e = await expenses.create(dto(over), recorder);
    await expenses.verify(e.id, undefined, verifier);
    return e;
  };

  const pay = (id: string, amount: string, over: Partial<{ accountId: string; key: string }> = {}) =>
    expenses.pay(id, { accountId: over.accountId ?? aed, amount, paidAt: TODAY, method: 'Bank transfer', reference: `REF-${++seq}`, idempotencyKey: over.key ?? `${run}-${++seq}` }, recorder);

  const balance = async (id: string) => Number((await accounts.get(id)).balance);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const audit = { recordInTx: jest.fn(), record: jest.fn() } as never;
    const rbac = { getPermissionsForUser: (id: string) => Promise.resolve(new Set(perms[id] ?? [])) } as never;
    const ids = new IdGeneratorService(prisma);
    const ledger = new LedgerService(prisma, ids, audit);
    accounts = new AccountService(prisma, ids, audit, ledger, new ExchangeRateService(prisma, audit));
    expenses = new ExpenseService(prisma, ids, audit, ledger, rbac);

    recorder = await newUser('recorder', ['finance.expense.create', 'finance.expense.read']);
    verifier = await newUser('verifier', ['finance.expense.read', 'finance.expense.verify']);
    manager = await newUser('manager', ['finance.expense.read']);
    marketer = await newUser('marketer', ['finance.expense.submit']);
    outsider = await newUser('outsider', []);

    const open = { type: 'BANK' as const, openingBalance: '100000.00', openingBalanceDate: '2026-01-01' };
    aed = (await accounts.create({ name: `EXP ${run} AED`, currency: 'AED', ...open }, recorder)).id;
    inr = (await accounts.create({ name: `EXP ${run} INR`, currency: 'INR', ...open }, recorder)).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('recording', () => {
    it('lets Finance record anything and a department submit only its own spending, seeing only its own', async () => {
      const finance = await expenses.create(dto(), recorder);
      expect(finance.verification).toBe('PENDING_VERIFICATION');
      expect(finance.sourceModule).toBe('FINANCE');
      expect(finance.paymentStatus).toBe('UNPAID');

      const ads = await expenses.create(dto({ department: 'MARKETING', category: 'MARKETING', description: 'Instagram ads' }), marketer);
      expect(ads.sourceModule).toBe('MARKETING');
      await expect(expenses.create(dto({ department: 'SALES' }), marketer)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(expenses.create(dto(), outsider)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(expenses.create(dto({ amount: '0' }), recorder)).rejects.toBeInstanceOf(BadRequestException);
      await expect(expenses.create(dto({ expenseDate: '2099-01-01' }), recorder)).rejects.toThrow(/future/);

      const mine = await expenses.list({ search: 'Instagram ads' }, marketer);
      expect(mine.data.map((e) => e.id)).toEqual([ads.id]);
      expect((await expenses.list({ search: finance.businessId }, marketer)).data).toHaveLength(0);
      await expect(expenses.get(finance.id, marketer)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('filters by source, department, category, verification, payment status, payee and expense date together', async () => {
      const payee = `Vendor ${run}`;
      const ads = await expenses.create(dto({ department: 'MARKETING', category: 'MARKETING', payeeName: payee, expenseDate: '2026-11-03' }), marketer);
      const rent = await expenses.create(dto({ payeeName: payee, expenseDate: '2026-11-20' }), recorder);
      await expenses.returnToSubmitter(rent.id, 'Attach the lease', verifier);
      const paid = await verified({ payeeName: payee, category: 'SOFTWARE', amount: '50.00' });
      await pay(paid.id, '50.00');

      const ids = async (q: Parameters<ExpenseService['list']>[0]) => (await expenses.list({ search: payee, ...q }, recorder)).data.map((e) => e.id).sort();
      expect(await ids({})).toEqual([ads.id, rent.id, paid.id].sort());
      expect(await ids({ source: 'MARKETING' })).toEqual([ads.id]);
      expect(await ids({ department: 'ADMINISTRATION', category: 'OFFICE' })).toEqual([rent.id]);
      expect(await ids({ verification: 'RETURNED' })).toEqual([rent.id]);
      expect(await ids({ verification: 'PENDING_VERIFICATION', paymentStatus: 'UNPAID' })).toEqual([ads.id]);
      expect(await ids({ paymentStatus: 'PAID' })).toEqual([paid.id]);
      expect(await ids({ from: '2026-11-01', to: '2026-11-10' })).toEqual([ads.id]);
    });
  });

  describe('verification', () => {
    it('needs someone other than the recorder, can be sent back and corrected, and rejection closes it', async () => {
      const e = await expenses.create(dto(), recorder);
      await expect(expenses.verify(e.id, undefined, recorder)).rejects.toBeInstanceOf(ForbiddenException);

      await expenses.returnToSubmitter(e.id, 'Attach the invoice', verifier);
      await expect(expenses.verify(e.id, undefined, verifier)).rejects.toBeInstanceOf(ConflictException);

      const fixed = await expenses.update(e.id, { amount: '1200.00', evidenceUrl: 'https://example.com/invoice.pdf' }, recorder);
      expect(fixed.verification).toBe('PENDING_VERIFICATION');
      expect(fixed.amount.toFixed(2)).toBe('1200.00');

      const ok = await expenses.verify(e.id, 'Matches the invoice', verifier);
      expect(ok.verification).toBe('VERIFIED');
      await expect(expenses.update(e.id, { amount: '5.00' }, recorder)).rejects.toThrow(/waiting or were sent back/);

      const bad = await expenses.create(dto(), recorder);
      await expenses.reject(bad.id, 'Not a company cost', verifier);
      await expect(expenses.update(bad.id, { description: 'again' }, recorder)).rejects.toBeInstanceOf(BadRequestException);
      await expect(pay(bad.id, '10.00')).rejects.toThrow(/verified/);
    });
  });

  describe('paying', () => {
    it('posts money out of the chosen account, in parts, and the status follows what was paid', async () => {
      const e = await verified({ amount: '1000.00' });
      const before = await balance(aed);

      const first = await pay(e.id, '400.00');
      expect(await balance(aed)).toBe(before - 400);
      let now = await expenses.get(e.id, recorder);
      expect(now.paymentStatus).toBe('PARTIALLY_PAID');
      expect(now.remaining).toBe('600.00');

      await expect(pay(e.id, '700.00')).rejects.toThrow(/Only 600.00 is still unpaid/);
      await pay(e.id, '600.00');
      now = await expenses.get(e.id, recorder);
      expect(now.paymentStatus).toBe('PAID');
      expect(await balance(aed)).toBe(before - 1000);

      const entry = await prisma.ledgerEntry.findUniqueOrThrow({ where: { id: first.ledgerEntryId } });
      expect(entry.direction).toBe('MONEY_OUT');
      expect(entry.sourceModule).toBe('EXPENSE');
      expect((await expenses.list({ paymentStatus: 'PAID', search: e.businessId }, recorder)).data).toHaveLength(1);
      expect((await expenses.list({ paymentStatus: 'PARTIALLY_PAID', search: e.businessId }, recorder)).data).toHaveLength(0);
    });

    it('refuses unverified expenses, the wrong currency, and a reused key with a different amount; a retry pays once', async () => {
      const waiting = await expenses.create(dto(), recorder);
      await expect(pay(waiting.id, '10.00')).rejects.toThrow(/Only verified/);

      const e = await verified();
      await expect(pay(e.id, '10.00', { accountId: inr })).rejects.toThrow(/pay from a AED account/);

      const before = await balance(aed);
      const key = `${run}-retry`;
      const a = await pay(e.id, '100.00', { key });
      const b = await pay(e.id, '100.00', { key });
      expect(b.id).toBe(a.id);
      expect(await balance(aed)).toBe(before - 100);
      await expect(pay(e.id, '150.00', { key })).rejects.toBeInstanceOf(ConflictException);
    });

    it('pays a large expense as soon as it is verified: there is no extra approval step', async () => {
      const big = await verified({ amount: '15000.00' });
      expect((await expenses.get(big.id, recorder)).requiresApproval).toBe(false);
      await expect(pay(big.id, '15000.00')).resolves.toBeDefined();
    });
  });

  describe('corrections', () => {
    it('reverses a payment (ledger reversed, balance restored, unpaid again) and cancels a verified expense only when nothing is paid', async () => {
      const e = await verified({ amount: '500.00' });
      const before = await balance(aed);
      const payment = await pay(e.id, '500.00');

      await expect(expenses.cancel(e.id, 'Duplicate', manager)).rejects.toThrow(/Reverse the payments first/);
      await expenses.reversePayment(payment.id, 'Paid the wrong vendor', manager);
      expect(await balance(aed)).toBe(before);
      expect((await expenses.get(e.id, recorder)).paymentStatus).toBe('UNPAID');
      await expect(expenses.reversePayment(payment.id, 'again', manager)).rejects.toBeInstanceOf(ConflictException);

      const cancelled = await expenses.cancel(e.id, 'Duplicate of another bill', manager);
      expect(cancelled.paymentStatus).toBe('CANCELLED');
      await expect(pay(e.id, '10.00')).rejects.toThrow(/cancelled/);
      await expect(expenses.cancel(e.id, 'again', manager)).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('intake from other modules', () => {
    it('never duplicates a record, updates it while it is unverified, and refuses a changed amount after verification', async () => {
      const input = {
        sourceModule: 'HR' as const,
        sourceReference: `PAYROLL-${run}`,
        expenseDate: new Date(TODAY),
        department: 'HR' as const,
        category: 'SALARIES' as const,
        description: 'November salaries',
        amount: '20000.00',
        currency: 'AED' as const,
        actorUserId: recorder,
      };
      const first = await expenses.receiveFromModule(input);
      const again = await expenses.receiveFromModule(input);
      expect(again.id).toBe(first.id);
      expect(await prisma.expense.count({ where: { sourceModule: 'HR', sourceReference: input.sourceReference } })).toBe(1);

      const changed = await expenses.receiveFromModule({ ...input, amount: '21000.00' });
      expect(changed.id).toBe(first.id);
      expect(changed.amount.toFixed(2)).toBe('21000.00');
      await expect(expenses.update(first.id, { description: 'x' }, recorder)).rejects.toThrow(/another module/);

      await expenses.verify(first.id, undefined, verifier);
      await expect(expenses.receiveFromModule({ ...input, amount: '22000.00' })).rejects.toBeInstanceOf(ConflictException);
      await expect(expenses.receiveFromModule(input)).rejects.toBeInstanceOf(ConflictException); // 20000 vs verified 21000
    });
  });

  describe('summary', () => {
    it('counts what needs verifying, approving and paying per currency', async () => {
      await expenses.create(dto({ amount: '77.00' }), recorder);
      const rows = await expenses.summary(recorder);
      const row = rows.find((r) => r.currency === 'AED');
      expect(row?.awaitingVerification.count).toBeGreaterThan(0);
      expect(Number(row?.paidThisMonth)).toBeGreaterThan(0);
      await expect(expenses.summary(outsider)).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('database protection', () => {
    it('freezes a verified expense and every payment, and never deletes either', async () => {
      const e = await verified({ amount: '300.00' });
      const payment = await pay(e.id, '100.00');

      await expect(prisma.expense.update({ where: { id: e.id }, data: { amount: 1 } })).rejects.toThrow(/verified expense cannot be changed/);
      await expect(prisma.expense.update({ where: { id: e.id }, data: { payeeName: 'Someone else' } })).rejects.toThrow(/verified expense cannot be changed/);
      await expect(prisma.expense.delete({ where: { id: e.id } })).rejects.toThrow(/cannot be deleted/);
      await expect(prisma.expensePayment.update({ where: { id: payment.id }, data: { amount: 1 } })).rejects.toThrow(/immutable/);
      await expect(prisma.expensePayment.delete({ where: { id: payment.id } })).rejects.toThrow(/cannot be deleted/);

      const rejected = await expenses.create(dto(), recorder);
      await expenses.reject(rejected.id, 'No', verifier);
      await expect(prisma.expense.update({ where: { id: rejected.id }, data: { description: 'edited' } })).rejects.toThrow(/rejected expense cannot be changed/);
    });
  });

  describe('the same expense typed twice', () => {
    const asked = { response: expect.objectContaining({ code: 'POSSIBLE_DUPLICATE' }) };
    let n = 0;
    /** Its own amount per test, so other rows in the database never match. */
    const facts = (over: Partial<CreateExpenseDto> = {}) => dto({ amount: `${(Date.now() % 100000) + 7}.${10 + (++n % 80)}`, payeeName: `Shop ${run}${n}`, expenseDate: '2026-11-15', confirmDuplicate: undefined, ...over });

    it('asks, records it once confirmed, and shows the other one until it is paid', async () => {
      const e = facts();
      const first = await expenses.create(e, recorder);
      await expect(expenses.create({ ...e, description: 'Typed again', payeeName: e.payeeName?.toUpperCase() }, recorder)).rejects.toMatchObject(asked);
      const second = await expenses.create({ ...e, confirmDuplicate: true }, recorder);
      expect((await expenses.get(second.id, verifier)).similar.map((s) => s.id)).toEqual([first.id]);
      await expenses.reject(first.id, 'Entered twice', verifier);
      expect((await expenses.get(second.id, verifier)).similar).toEqual([]);
      await expect(expenses.create({ ...e, description: 'x' }, recorder)).rejects.toMatchObject(asked);
    });

    it('does not ask about monthly rent, another payee or another amount', async () => {
      const e = facts();
      await expenses.create(e, recorder);
      await expect(expenses.create({ ...e, expenseDate: '2026-12-15' }, recorder)).resolves.toBeDefined();
      await expect(expenses.create({ ...e, payeeName: 'Someone else', description: 'Something else' }, recorder)).resolves.toBeDefined();
      await expect(expenses.create({ ...e, amount: '1.23', payeeName: `P${run}` }, recorder)).resolves.toBeDefined();
    });

    it('asks when one has no payee but the category matches', async () => {
      const e = facts();
      await expenses.create(e, recorder);
      await expect(expenses.create({ ...e, payeeName: undefined, description: 'No payee' }, recorder)).rejects.toMatchObject(asked);
    });

    it('does not show a department the details of someone else\'s expense', async () => {
      const e = facts({ department: 'MARKETING', category: 'MARKETING' });
      const theirs = await expenses.create(e, recorder);
      const failure = await expenses.create(e, marketer).catch((x: Error) => x);
      expect(failure).toMatchObject(asked);
      expect((failure as Error).message).not.toContain(theirs.businessId);
      expect((failure as Error).message).toMatch(/Ask Finance/);
    });

    it('records only one when two people type it at once', async () => {
      const e = facts();
      const results = await Promise.allSettled([expenses.create(e, recorder), expenses.create(e, recorder)]);
      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    });
  });
});
