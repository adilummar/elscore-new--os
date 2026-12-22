/**
 * Cash & Bank integration tests against a REAL PostgreSQL database.
 *
 * Skipped unless FINANCE_IT_DATABASE_URL is set. Use a throwaway database that has
 * all migrations applied (the tests insert and never clean up the ledger, because
 * the ledger is append-only by design):
 *
 *   createdb elscore_finance_it
 *   DATABASE_URL=<url> npx prisma migrate deploy
 *   FINANCE_IT_DATABASE_URL=<url> npx jest src/modules/finance/cash-bank
 *
 * Audit is stubbed because audit rows reference real users.
 */
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Currency, FinanceAccountType, LedgerDirection } from '@prisma/client';

import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';

import { AccountService } from './account.service';
import { ExchangeRateService } from './exchange-rate.service';
import { LedgerService } from './ledger.service';
import { TransferService } from './transfer.service';

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Cash & Bank (real database)', () => {
  let prisma: PrismaService;
  let accounts: AccountService;
  let transfers: TransferService;
  let ledger: LedgerService;
  let rates: ExchangeRateService;

  const run = Date.now().toString(36);
  const maker = 'user-maker';
  const checker = 'user-checker';
  const TODAY = new Date().toISOString().slice(0, 10);

  const newAccount = (suffix: string, currency: Currency, opening = '1000.00', type: FinanceAccountType = 'BANK') =>
    accounts.create(
      { name: `IT ${run} ${suffix}`, type, currency, openingBalance: opening, openingBalanceDate: '2026-01-01' },
      maker,
    );

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const audit = { recordInTx: jest.fn(), record: jest.fn() } as never;
    const ids = new IdGeneratorService(prisma);
    ledger = new LedgerService(prisma, ids, audit);
    rates = new ExchangeRateService(prisma, audit);
    accounts = new AccountService(prisma, ids, audit, ledger, rates);
    transfers = new TransferService(prisma, ids, audit, ledger, rates);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('accounts and direct entries', () => {
    it('starts at the opening balance and rejects duplicate names', async () => {
      const a = await newAccount('dup', 'AED', '250.50');
      expect(a.balance).toBe('250.50');
      await expect(newAccount('dup', 'AED')).rejects.toBeInstanceOf(ConflictException);
    });

    it('calculates balance from entries and is idempotent on retry', async () => {
      const a = await newAccount('direct', 'AED', '100.00');
      const base = { entryDate: TODAY, description: 'Bank fee', category: 'bank_fee' };
      const first = await accounts.postDirect(a.id, { ...base, direction: 'MONEY_OUT', amount: '30.00', idempotencyKey: `k1-${run}` }, maker);
      const retry = await accounts.postDirect(a.id, { ...base, direction: 'MONEY_OUT', amount: '30.00', idempotencyKey: `k1-${run}` }, maker);
      expect(retry.id).toBe(first.id);
      await accounts.postDirect(a.id, { ...base, direction: 'MONEY_IN', amount: '5.25', description: 'Interest', category: 'interest', idempotencyKey: `k2-${run}` }, maker);
      expect((await accounts.get(a.id)).balance).toBe('75.25');

      await expect(
        accounts.postDirect(a.id, { ...base, direction: 'MONEY_OUT', amount: '31.00', idempotencyKey: `k1-${run}` }, maker),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('rejects entries dated before the opening balance date', async () => {
      const a = await newAccount('early', 'AED');
      await expect(
        accounts.postDirect(a.id, { direction: 'MONEY_IN', amount: '1.00', entryDate: '2025-12-31', description: 'x', category: 'other', idempotencyKey: `early-${run}` }, maker),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('reverses an entry once, restores the balance and keeps both rows', async () => {
      const a = await newAccount('reverse', 'AED', '100.00');
      const e = await accounts.postDirect(a.id, { direction: 'MONEY_OUT', amount: '40.00', entryDate: TODAY, description: 'Oops', category: 'other', idempotencyKey: `rev-${run}` }, maker);
      expect((await accounts.get(a.id)).balance).toBe('60.00');

      await accounts.reverseDirect(e.id, { reason: 'Posted twice' }, checker);
      expect((await accounts.get(a.id)).balance).toBe('100.00');
      await expect(accounts.reverseDirect(e.id, { reason: 'again' }, checker)).rejects.toBeInstanceOf(ConflictException);

      const rows = await prisma.ledgerEntry.findMany({ where: { accountId: a.id } });
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.id === e.id)?.status).toBe('REVERSED');
    });

    it('blocks new postings on an inactive account but still reports its history', async () => {
      const a = await newAccount('closed', 'AED', '10.00');
      await expect(accounts.deactivate(a.id, { reason: 'Account closed at bank' }, checker)).rejects.toThrow(/remaining funds/);
      const closed = await accounts.deactivate(a.id, { reason: 'Account closed at bank', remainingFundsNote: 'Balance of 10.00 paid out in cash' }, checker);
      expect(closed.status).toBe('INACTIVE');
      expect(closed.closingBalance?.toString()).toBe('10');
      await expect(
        accounts.postDirect(a.id, { direction: 'MONEY_IN', amount: '1.00', entryDate: TODAY, description: 'x', category: 'other', idempotencyKey: `inact-${run}` }, maker),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('the database itself refuses to delete or edit ledger entries', async () => {
      const a = await newAccount('immutable', 'AED');
      const e = await accounts.postDirect(a.id, { direction: 'MONEY_IN', amount: '9.00', entryDate: TODAY, description: 'x', category: 'other', idempotencyKey: `imm-${run}` }, maker);
      await expect(prisma.ledgerEntry.delete({ where: { id: e.id } })).rejects.toThrow(/cannot be deleted/);
      await expect(prisma.ledgerEntry.update({ where: { id: e.id }, data: { amount: 999 } })).rejects.toThrow(/immutable/);
      // Descriptive and evidence fields are frozen too, not just money columns.
      await expect(prisma.ledgerEntry.update({ where: { id: e.id }, data: { description: 'rewritten' } })).rejects.toThrow(/immutable/);
      await expect(prisma.ledgerEntry.update({ where: { id: e.id }, data: { evidenceRef: 'forged' } })).rejects.toThrow(/immutable/);
      // Status only moves POSTED -> REVERSED, never back.
      await prisma.ledgerEntry.update({ where: { id: e.id }, data: { status: 'REVERSED' } });
      await expect(prisma.ledgerEntry.update({ where: { id: e.id }, data: { status: 'POSTED' } })).rejects.toThrow(/POSTED to REVERSED/);
    });
  });

  describe('transfers', () => {
    it('same currency: both sides post together and balances move', async () => {
      const from = await newAccount('t-from', 'AED', '500.00');
      const to = await newAccount('t-to', 'AED', '0.00', 'CASH');
      const t = await transfers.create(
        { sourceAccountId: from.id, destinationAccountId: to.id, amountSent: '200.00', amountReceived: '200.00', chargesAmount: '2.50', transferDate: TODAY },
        maker,
      );
      expect(t.requiresApproval).toBe(false);
      expect((await accounts.get(from.id)).balance).toBe('500.00'); // nothing moves until confirmed

      const done = await transfers.confirm(t.id, maker);
      expect(done.status).toBe('COMPLETED');
      expect((await accounts.get(from.id)).balance).toBe('297.50');
      expect((await accounts.get(to.id)).balance).toBe('200.00');

      const entries = await prisma.ledgerEntry.findMany({ where: { transferId: t.id } });
      expect(entries).toHaveLength(3);
      expect(entries.filter((e) => e.direction === LedgerDirection.MONEY_IN)).toHaveLength(1);
      await expect(transfers.confirm(t.id, maker)).rejects.toBeInstanceOf(ConflictException);
    });

    it('two simultaneous confirms post the entries only once', async () => {
      const from = await newAccount('race-from', 'AED', '500.00');
      const to = await newAccount('race-to', 'AED', '0.00');
      const t = await transfers.create(
        { sourceAccountId: from.id, destinationAccountId: to.id, amountSent: '100.00', amountReceived: '100.00', transferDate: TODAY },
        maker,
      );
      const results = await Promise.allSettled([transfers.confirm(t.id, maker), transfers.confirm(t.id, maker)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await prisma.ledgerEntry.count({ where: { transferId: t.id } })).toBe(2);
      expect((await accounts.get(from.id)).balance).toBe('400.00');
    });

    it('rejects mismatched same-currency amounts and missing cross-currency rate', async () => {
      const aed = await newAccount('v-aed', 'AED');
      const aed2 = await newAccount('v-aed2', 'AED');
      const inr = await newAccount('v-inr', 'INR');
      await expect(
        transfers.create({ sourceAccountId: aed.id, destinationAccountId: aed2.id, amountSent: '100.00', amountReceived: '99.00', transferDate: TODAY }, maker),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        transfers.create({ sourceAccountId: aed.id, destinationAccountId: inr.id, amountSent: '100.00', amountReceived: '2200.00', transferDate: TODAY }, maker),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        transfers.create({ sourceAccountId: aed.id, destinationAccountId: aed.id, amountSent: '1.00', amountReceived: '1.00', transferDate: TODAY }, maker),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('cross-currency keeps each account in its own currency', async () => {
      const aed = await newAccount('x-aed', 'AED', '1000.00');
      const inr = await newAccount('x-inr', 'INR', '0.00');
      const t = await transfers.create(
        { sourceAccountId: aed.id, destinationAccountId: inr.id, amountSent: '100.00', amountReceived: '2265.00', exchangeRate: '22.65', transferDate: TODAY },
        maker,
      );
      await transfers.confirm(t.id, maker);
      expect((await accounts.get(aed.id)).balance).toBe('900.00');
      expect((await accounts.get(inr.id)).balance).toBe('2265.00');
    });

    it('records the realised exchange gain or loss against the rate on file, apart from income and expenses', async () => {
      await rates.set({ fromCurrency: 'AED', toCurrency: 'INR', rate: '22.50', rateDate: TODAY }, checker);
      const aed = await newAccount('fx-aed', 'AED', '1000.00');
      const inr = await newAccount('fx-inr', 'INR', '0.00');
      const gain = await transfers.create(
        { sourceAccountId: aed.id, destinationAccountId: inr.id, amountSent: '100.00', amountReceived: '2265.00', exchangeRate: '22.65', chargesAmount: '5.00', transferDate: TODAY },
        maker,
      );
      const row = await prisma.fundTransfer.findUniqueOrThrow({ where: { id: gain.id } });
      // 2265 received; 100 x 22.50 on file = 2250, so a 15.00 INR gain. The fee stays in charges.
      expect(row.referenceRate?.toFixed(2)).toBe('22.50');
      expect(row.exchangeDifference?.toFixed(2)).toBe('15.00');
      expect(row.chargesAmount.toFixed(2)).toBe('5.00');

      const same = await transfers.create(
        { sourceAccountId: aed.id, destinationAccountId: (await newAccount('fx-aed2', 'AED', '0.00')).id, amountSent: '10.00', amountReceived: '10.00', transferDate: TODAY },
        maker,
      );
      expect((await prisma.fundTransfer.findUniqueOrThrow({ where: { id: same.id } })).exchangeDifference).toBeNull();
    });

    it('large transfers need approval from a different person', async () => {
      const from = await newAccount('big-from', 'AED', '900000.00');
      const to = await newAccount('big-to', 'AED', '0.00');
      const t = await transfers.create(
        { sourceAccountId: from.id, destinationAccountId: to.id, amountSent: '60000.00', amountReceived: '60000.00', transferDate: TODAY },
        maker,
      );
      expect(t.requiresApproval).toBe(true);
      await expect(transfers.confirm(t.id, maker)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(transfers.approve(t.id, maker)).rejects.toBeInstanceOf(ForbiddenException);
      await transfers.approve(t.id, checker);
      expect((await transfers.confirm(t.id, maker)).status).toBe('COMPLETED');
    });

    it('approval limits are per currency, so INR is not held to the AED number', async () => {
      const inrA = await newAccount('lim-inr-a', 'INR', '5000000.00');
      const inrB = await newAccount('lim-inr-b', 'INR', '0.00');
      const mid = await transfers.create(
        { sourceAccountId: inrA.id, destinationAccountId: inrB.id, amountSent: '60000.00', amountReceived: '60000.00', transferDate: TODAY },
        maker,
      );
      expect(mid.requiresApproval).toBe(false); // would be true if the AED limit of 50,000 applied
      const big = await transfers.create(
        { sourceAccountId: inrA.id, destinationAccountId: inrB.id, amountSent: '1000000.00', amountReceived: '1000000.00', transferDate: TODAY },
        maker,
      );
      expect(big.requiresApproval).toBe(true);
      await expect(transfers.confirm(big.id, maker)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects cross-currency amounts that disagree with the rate, accepts small differences', async () => {
      const aed = await newAccount('rate-aed', 'AED', '1000.00');
      const inr = await newAccount('rate-inr', 'INR', '0.00');
      const base = { sourceAccountId: aed.id, destinationAccountId: inr.id, amountSent: '100.00', exchangeRate: '22.65', transferDate: TODAY };
      await expect(transfers.create({ ...base, amountReceived: '10.00' }, maker)).rejects.toThrow(/does not match/);
      await expect(transfers.create({ ...base, amountReceived: '2300.00' }, maker)).rejects.toThrow(/does not match/);
      // within 1% (rounding at the bank) is fine
      await expect(transfers.create({ ...base, amountReceived: '2260.00' }, maker)).resolves.toBeDefined();
    });

    it('cancelled transfers move no money', async () => {
      const from = await newAccount('c-from', 'AED', '50.00');
      const to = await newAccount('c-to', 'AED', '0.00');
      const t = await transfers.create(
        { sourceAccountId: from.id, destinationAccountId: to.id, amountSent: '10.00', amountReceived: '10.00', transferDate: TODAY },
        maker,
      );
      await transfers.cancel(t.id, maker);
      await expect(transfers.confirm(t.id, maker)).rejects.toBeInstanceOf(ConflictException);
      expect((await accounts.get(from.id)).balance).toBe('50.00');
    });

    it('lists transfers by account (either side), date, status and reference', async () => {
      const a = await newAccount('f-a', 'AED', '1000.00');
      const b = await newAccount('f-b', 'AED', '0.00');
      const c = await newAccount('f-c', 'AED', '0.00');
      const ref = `REF-${run}`;
      const ab = await transfers.create({ sourceAccountId: a.id, destinationAccountId: b.id, amountSent: '10.00', amountReceived: '10.00', transferDate: '2026-03-10', reference: ref }, maker);
      await transfers.confirm(ab.id, maker);
      const ca = await transfers.create({ sourceAccountId: a.id, destinationAccountId: c.id, amountSent: '5.00', amountReceived: '5.00', transferDate: '2026-04-02' }, maker);

      const ids = async (q: Parameters<TransferService['list']>[0]) => (await transfers.list({ limit: 100, ...q })).data.map((t: { id: string }) => t.id).sort();
      expect(await ids({ accountId: a.id })).toEqual([ab.id, ca.id].sort());
      expect(await ids({ accountId: b.id })).toEqual([ab.id]); // destination side counts too
      expect(await ids({ accountId: a.id, status: 'COMPLETED' })).toEqual([ab.id]);
      expect(await ids({ accountId: a.id, status: 'PENDING_CONFIRMATION' })).toEqual([ca.id]);
      expect(await ids({ accountId: a.id, from: '2026-04-01', to: '2026-04-30' })).toEqual([ca.id]);
      expect(await ids({ search: ref.toLowerCase() })).toEqual([ab.id]);
      expect(await ids({ search: ca.businessId })).toEqual([ca.id]);
    });
  });

  describe('exchange rate history', () => {
    it('a correction is a new row; the newest wins and old reports can be reproduced', async () => {
      const date = '2026-10-15';
      await rates.set({ fromCurrency: 'INR', toCurrency: 'AED', rate: '0.0400', rateDate: date }, checker);
      const between = new Date();
      await new Promise((r) => setTimeout(r, 50));
      await rates.set({ fromCurrency: 'INR', toCurrency: 'AED', rate: '0.0410', rateDate: date }, checker);

      const rows = await prisma.exchangeRate.findMany({ where: { fromCurrency: 'INR', toCurrency: 'AED', rateDate: new Date(date) } });
      expect(rows.length).toBeGreaterThanOrEqual(2);

      const latest = await rates.resolve('INR', 'AED', new Date(date));
      expect(latest?.rate.toFixed(4)).toBe('0.0410');
      const asKnownThen = await rates.resolve('INR', 'AED', new Date(date), between);
      expect(asKnownThen?.rate.toFixed(4)).toBe('0.0400');

      await expect(prisma.exchangeRate.update({ where: { id: rows[0].id }, data: { rate: 9 } })).rejects.toThrow(/history/);
      await expect(prisma.exchangeRate.delete({ where: { id: rows[0].id } })).rejects.toThrow(/history/);
    });
  });

  describe('exchange rates and consolidated summary', () => {
    it('keeps currencies separate and converts only with a recorded rate', async () => {
      await newAccount('sum-aed', 'AED', '100.00');
      await newAccount('sum-inr', 'INR', '2265.00');

      const before = await accounts.summary({ reportingCurrency: 'AED' });
      expect(before.totals.map((t) => t.currency).sort()).toEqual(['AED', 'INR']);

      await rates.set({ fromCurrency: 'INR', toCurrency: 'AED', rate: '0.04', rateDate: '2026-11-27' }, checker);
      const after = await accounts.summary({ reportingCurrency: 'AED', asOf: '2026-12-01' });
      expect(after.consolidated?.missingRates).toEqual([]);
      expect(after.consolidated?.conversions.find((c) => c.currency === 'INR')?.rate).toBe('0.04');

      // The reverse direction is derived by inverting the stored rate
      const inverse = await rates.resolve('AED', 'INR', new Date('2026-12-01'));
      expect(inverse?.inverted).toBe(true);
      expect(inverse?.rate.toFixed(2)).toBe('25.00');
    });
  });
});
