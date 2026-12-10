/**
 * Borrowing & Lending integration tests against a REAL PostgreSQL database.
 * Skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts for how to run).
 */
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { AccountService } from '../cash-bank/account.service';
import { ExchangeRateService } from '../cash-bank/exchange-rate.service';
import { LedgerService } from '../cash-bank/ledger.service';
import { ReportsService } from '../reports/reports.service';

import { BorrowingService } from './borrowing.service';

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Borrowing & Lending (real database)', () => {
  let prisma: PrismaService;
  let ledger: LedgerService;
  let accounts: AccountService;
  let borrowings: BorrowingService;
  let reports: ReportsService;

  const run = Date.now().toString(36) + 'b';
  let user: string;
  let aed: string;
  let inr: string;
  let seq = 0;
  const TODAY = new Date().toISOString().slice(0, 10);
  const key = () => `${run}-${++seq}`;

  const balance = async (id: string) => (await ledger.balanceOf(prisma, await prisma.financeAccount.findUniqueOrThrow({ where: { id } }))).toFixed(2);

  const borrow = (amount: string, extra: Partial<Parameters<BorrowingService['create']>[0]> = {}) =>
    borrowings.create(
      { direction: 'BORROWED', partyName: `Friend ${++seq}`, amount, currency: 'AED', startDate: TODAY, openingBalance: false, accountId: aed, paymentMethod: 'Bank transfer', idempotencyKey: key(), ...extra },
      user,
    );

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const audit = { recordInTx: jest.fn(), record: jest.fn() } as never;
    const ids = new IdGeneratorService(prisma);
    ledger = new LedgerService(prisma, ids, audit);
    const rates = new ExchangeRateService(prisma, audit);
    accounts = new AccountService(prisma, ids, audit, ledger, rates);
    borrowings = new BorrowingService(prisma, ids, audit, ledger);
    reports = new ReportsService(prisma, accounts, rates);

    user = (await prisma.user.create({ data: { email: `brw-${run}@it.test`, passwordHash: 'x' } })).id;
    aed = (await accounts.create({ name: `BRW ${run} AED`, currency: 'AED', type: 'BANK', openingBalance: '10000.00', openingBalanceDate: '2026-01-01' }, user)).id;
    inr = (await accounts.create({ name: `BRW ${run} INR`, currency: 'INR', type: 'BANK', openingBalance: '0.00', openingBalanceDate: '2026-01-01' }, user)).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('borrowing puts money into the account and records what we owe; repaying in parts settles it', async () => {
    const before = new Prisma.Decimal(await balance(aed));
    const b = await borrow('3000.00');
    expect(b.status).toBe('OPEN');
    expect(b.outstanding).toBe('3000.00');
    expect(await balance(aed)).toBe(before.add(3000).toFixed(2));

    const entry = await prisma.ledgerEntry.findUniqueOrThrow({ where: { id: b.movements[0].ledgerEntry!.id } });
    expect(entry).toMatchObject({ direction: 'MONEY_IN', sourceModule: 'BORROWING', category: 'BORROWED' });

    const half = await borrowings.recordRepayment(b.id, { amount: '1000.00', date: TODAY, accountId: aed, idempotencyKey: key() }, user);
    expect(half).toMatchObject({ status: 'OPEN', outstanding: '2000.00', repaid: '1000.00' });
    const done = await borrowings.recordRepayment(b.id, { amount: '2000.00', date: TODAY, accountId: aed, idempotencyKey: key() }, user);
    expect(done).toMatchObject({ status: 'SETTLED', outstanding: '0.00' });
    expect(await balance(aed)).toBe(before.toFixed(2));
  });

  it('lending takes money out and receiving it back puts it in', async () => {
    const before = new Prisma.Decimal(await balance(aed));
    const l = await borrow('500.00', { direction: 'LENT' });
    expect(await balance(aed)).toBe(before.sub(500).toFixed(2));
    const back = await borrowings.recordRepayment(l.id, { amount: '500.00', date: TODAY, accountId: aed, idempotencyKey: key() }, user);
    expect(back.status).toBe('SETTLED');
    expect(await balance(aed)).toBe(before.toFixed(2));
    const repayEntry = await prisma.ledgerEntry.findUniqueOrThrow({ where: { id: back.movements[1].ledgerEntry!.id } });
    expect(repayEntry).toMatchObject({ direction: 'MONEY_IN', category: 'LENDING_RECEIVED_BACK' });
  });

  it('cannot repay more than is still owed, in the service and in the database', async () => {
    const b = await borrow('100.00');
    await expect(borrowings.recordRepayment(b.id, { amount: '100.01', date: TODAY, accountId: aed, idempotencyKey: key() }, user)).rejects.toThrow(/Only 100.00 AED/);
    // Straight to the table, past the service: the trigger still refuses.
    const spare = await prisma.ledgerEntry.create({
      data: { businessId: `LDG-S-${run}`, accountId: aed, direction: 'MONEY_OUT', amount: '150.00', currency: 'AED', entryDate: new Date(), description: 'Spare for test', sourceModule: 'DIRECT', idempotencyKey: key(), createdBy: user },
    });
    await expect(
      prisma.borrowingMovement.create({
        data: { borrowingId: b.id, kind: 'REPAYMENT', amount: '150.00', movementDate: new Date(), accountId: aed, ledgerEntryId: spare.id, idempotencyKey: key(), createdBy: user },
      }),
    ).rejects.toThrow(/more than what is still owed/);
  });

  it('two repayments at the same time can never together pay back more than is owed', async () => {
    const b = await borrow('100.00');
    const results = await Promise.allSettled([
      borrowings.recordRepayment(b.id, { amount: '70.00', date: TODAY, accountId: aed, idempotencyKey: key() }, user),
      borrowings.recordRepayment(b.id, { amount: '70.00', date: TODAY, accountId: aed, idempotencyKey: key() }, user),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await borrowings.get(b.id)).outstanding).toBe('30.00');
  });

  it('the same form sent twice records once', async () => {
    const k = key();
    const input = { direction: 'BORROWED' as const, partyName: 'Twice', amount: '50.00', currency: 'AED' as const, startDate: TODAY, openingBalance: false, accountId: aed, idempotencyKey: k };
    const a = await borrowings.create(input, user);
    const b = await borrowings.create(input, user);
    expect(b.id).toBe(a.id);
    expect(await prisma.ledgerEntry.count({ where: { sourceRecordId: a.id } })).toBe(1);

    const rk = key();
    await borrowings.recordRepayment(a.id, { amount: '10.00', date: TODAY, accountId: aed, idempotencyKey: rk }, user);
    const again = await borrowings.recordRepayment(a.id, { amount: '10.00', date: TODAY, accountId: aed, idempotencyKey: rk }, user);
    expect(again.outstanding).toBe('40.00');
  });

  it('an opening balance moves no money and can be repaid from an account', async () => {
    const before = await balance(inr);
    const b = await borrowings.create(
      { direction: 'BORROWED', partyName: 'Old kadam', amount: '20000.00', currency: 'INR', startDate: '2026-06-01', openingBalance: true, idempotencyKey: key() },
      user,
    );
    expect(b.isOpeningBalance).toBe(true);
    expect(b.movements[0]).toMatchObject({ account: null, ledgerEntry: null });
    expect(await balance(inr)).toBe(before);

    await prisma.ledgerEntry.create({
      data: { businessId: `LDG-T-${run}`, accountId: inr, direction: 'MONEY_IN', amount: '5000.00', currency: 'INR', entryDate: new Date(), description: 'Funds for test', sourceModule: 'DIRECT', idempotencyKey: key(), createdBy: user },
    });
    const paid = await borrowings.recordRepayment(b.id, { amount: '5000.00', date: TODAY, accountId: inr, idempotencyKey: key() }, user);
    expect(paid.outstanding).toBe('15000.00');
  });

  it('reversing a repayment reopens a settled record and gives the money back to the account', async () => {
    const b = await borrow('200.00');
    const settled = await borrowings.recordRepayment(b.id, { amount: '200.00', date: TODAY, accountId: aed, idempotencyKey: key() }, user);
    const afterRepay = new Prisma.Decimal(await balance(aed));
    const repayment = settled.movements.find((m) => m.kind === 'REPAYMENT')!;

    const reopened = await borrowings.reverseMovement(b.id, repayment.id, { reason: 'Entered on the wrong record' }, user);
    expect(reopened).toMatchObject({ status: 'OPEN', outstanding: '200.00' });
    expect(await balance(aed)).toBe(afterRepay.add(200).toFixed(2));
    await expect(borrowings.reverseMovement(b.id, repayment.id, { reason: 'again' }, user)).rejects.toBeInstanceOf(ConflictException);
  });

  it('the start can only be reversed after its repayments, and that cancels the record', async () => {
    const b = await borrow('300.00');
    const r = await borrowings.recordRepayment(b.id, { amount: '100.00', date: TODAY, accountId: aed, idempotencyKey: key() }, user);
    const start = r.movements.find((m) => m.kind === 'START')!;
    const repayment = r.movements.find((m) => m.kind === 'REPAYMENT')!;
    await expect(borrowings.reverseMovement(b.id, start.id, { reason: 'Mistake' }, user)).rejects.toBeInstanceOf(BadRequestException);

    await borrowings.reverseMovement(b.id, repayment.id, { reason: 'Mistake' }, user);
    const cancelled = await borrowings.reverseMovement(b.id, start.id, { reason: 'Mistake' }, user);
    expect(cancelled).toMatchObject({ status: 'CANCELLED', outstanding: '0.00' });
    await expect(borrowings.recordRepayment(b.id, { amount: '1.00', date: TODAY, accountId: aed, idempotencyKey: key() }, user)).rejects.toBeInstanceOf(ConflictException);
  });

  it('checks the account currency, closed accounts and dates', async () => {
    await expect(borrow('10.00', { accountId: inr })).rejects.toThrow(/AED account/);
    await expect(borrow('10.00', { startDate: '2999-01-01' })).rejects.toThrow(/future/);
    await expect(borrow('10.00', { expectedReturnDate: '2020-01-01' })).rejects.toThrow(/before the start/);
    const b = await borrow('10.00');
    await expect(borrowings.recordRepayment(b.id, { amount: '1.00', date: '2020-01-01', accountId: aed, idempotencyKey: key() }, user)).rejects.toThrow(/before the start/);
  });

  it('the database keeps the terms and movements as history', async () => {
    const b = await borrow('40.00');
    await expect(prisma.borrowing.update({ where: { id: b.id }, data: { amount: '1.00' } })).rejects.toThrow();
    await expect(prisma.borrowing.delete({ where: { id: b.id } })).rejects.toThrow();
    await expect(prisma.borrowingMovement.update({ where: { id: b.movements[0].id }, data: { amount: '1.00' } })).rejects.toThrow();
    await expect(prisma.borrowingMovement.delete({ where: { id: b.movements[0].id } })).rejects.toThrow();
    // Details that do not change what is owed can be changed.
    const updated = await borrowings.update(b.id, { expectedReturnDate: '2099-12-31', notes: 'Agreed on the phone' }, user);
    expect(updated.notes).toBe('Agreed on the phone');
  });

  it('marks open records past their expected return date as overdue in the summary', async () => {
    const b = await borrow('60.00', { direction: 'LENT', startDate: '2026-01-05', expectedReturnDate: '2026-01-31' });
    expect((await borrowings.get(b.id)).overdue).toBe(true);
    const s = await borrowings.summary();
    expect(Number(s.owedToUs.overdue.AED)).toBeGreaterThanOrEqual(60);
  });

  it('reports keep borrowing out of income, expenses and the result', async () => {
    const q = { from: TODAY, to: TODAY, accountId: aed };
    const before = await reports.overview(q);
    await borrow('777.00');
    const after = await reports.overview(q);
    expect(after.totals.moneyIn).toEqual(before.totals.moneyIn);
    expect(after.totals.expenses).toEqual(before.totals.expenses);
    expect(after.totals.result).toEqual(before.totals.result);
    const was = new Prisma.Decimal(before.borrowing?.borrowed.received.AED ?? 0);
    expect(after.borrowing?.borrowed.received.AED).toBe(was.add(777).toFixed(2));
  });
});
