/**
 * Reconciliation integration tests against a REAL PostgreSQL database.
 * Skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts header).
 * Every test uses its own account, so runs do not interfere with each other.
 */
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';

import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';

import { AccountService } from './account.service';
import { ExchangeRateService } from './exchange-rate.service';
import { LedgerService } from './ledger.service';
import { ReconciliationService } from './reconciliation.service';
import { TransferService } from './transfer.service';

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Reconciliation (real database)', () => {
  let prisma: PrismaService;
  let accounts: AccountService;
  let rec: ReconciliationService;
  let transfers: TransferService;

  const run = Date.now().toString(36) + 'r';
  const preparer = 'user-preparer';
  const manager = 'user-manager';
  let seq = 0;

  const newAccount = async (opening = '1000.00') =>
    accounts.create(
      { name: `REC ${run} ${++seq}`, type: 'BANK', currency: 'AED', openingBalance: opening, openingBalanceDate: '2026-01-01' },
      preparer,
    );

  const post = (accountId: string, direction: 'MONEY_IN' | 'MONEY_OUT', amount: string, date: string, ref?: string) =>
    accounts.postDirect(
      accountId,
      { direction, amount, entryDate: date, description: `Entry ${ref ?? ''}`, category: 'OTHER', bankReference: ref, idempotencyKey: `${run}-${++seq}` },
      preparer,
    );

  const NOV = { periodStart: '2026-11-01', periodEnd: '2026-11-30' };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const audit = { recordInTx: jest.fn(), record: jest.fn() } as never;
    const ids = new IdGeneratorService(prisma);
    const ledger = new LedgerService(prisma, ids, audit);
    accounts = new AccountService(prisma, ids, audit, ledger, new ExchangeRateService(prisma, audit));
    rec = new ReconciliationService(prisma, ids, audit, ledger);
    transfers = new TransferService(prisma, ids, audit, ledger, new ExchangeRateService(prisma, audit));
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  /** Account with an on-statement receipt and an uncleared cheque. Returns ids. */
  async function scenario() {
    const account = await newAccount('1000.00');
    const received = await post(account.id, 'MONEY_IN', '500.00', '2026-11-03', 'TXN-1');
    const cheque = await post(account.id, 'MONEY_OUT', '120.00', '2026-11-10', 'CHQ-77');
    const statement = await rec.importStatement(
      account.id,
      {
        ...NOV,
        openingBalance: '1000.00',
        closingBalance: '1485.00',
        lines: [
          { lineDate: '2026-11-04', description: 'Parent payment', reference: 'TXN-1', direction: 'MONEY_IN', amount: '500.00' },
          { lineDate: '2026-11-20', description: 'Monthly bank fee', direction: 'MONEY_OUT', amount: '15.00' },
        ],
      },
      preparer,
    );
    return { account, received, cheque, statement, line1: statement.lines[0], line2: statement.lines[1] };
  }

  describe('import rules', () => {
    it('rejects lines that do not add up to the statement balances', async () => {
      const a = await newAccount();
      await expect(
        rec.importStatement(a.id, { ...NOV, openingBalance: '1000.00', closingBalance: '1600.00', lines: [{ lineDate: '2026-11-04', description: 'x', direction: 'MONEY_IN', amount: '500.00' }] }, preparer),
      ).rejects.toThrow(/do not add up/);
    });

    it('rejects lines dated outside the period and overlapping statements', async () => {
      const a = await newAccount();
      await expect(
        rec.importStatement(a.id, { ...NOV, openingBalance: '0', closingBalance: '5.00', lines: [{ lineDate: '2026-12-01', description: 'x', direction: 'MONEY_IN', amount: '5.00' }] }, preparer),
      ).rejects.toBeInstanceOf(BadRequestException);

      const ok = { openingBalance: '0', closingBalance: '5.00', lines: [{ lineDate: '2026-11-04', description: 'x', direction: 'MONEY_IN' as const, amount: '5.00' }] };
      await rec.importStatement(a.id, { ...NOV, ...ok }, preparer);
      const overlapping = { ...ok, lines: [{ ...ok.lines[0], lineDate: '2026-11-20' }] };
      await expect(rec.importStatement(a.id, { periodStart: '2026-11-15', periodEnd: '2026-12-15', ...overlapping }, preparer)).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('full workflow', () => {
    it('suggests, matches, records the missing fee, then closes and locks the period', async () => {
      const { account, received, cheque, statement, line1, line2 } = await scenario();

      // Suggestions: the receipt matches on reference; the fee has no candidate.
      const suggestions = await rec.suggestions(statement.id);
      expect(suggestions.find((s) => s.lineId === line1.id)?.suggestedEntryId).toBe(received.id);
      expect(suggestions.find((s) => s.lineId === line2.id)?.suggestedEntryId).toBeNull();
      // Suggesting changed nothing
      expect((await rec.getStatement(statement.id)).summary.matchedLines).toBe(0);

      // Confirm the match; the fee is still unresolved so the statement cannot be submitted.
      const afterMatch = await rec.confirmMatches(statement.id, { matches: [{ lineId: line1.id, entryId: received.id }] }, preparer);
      expect(afterMatch.summary.unresolvedLines).toBe(1);
      expect(afterMatch.summary.readyToSubmit).toBe(false);
      await expect(rec.submit(statement.id, preparer)).rejects.toThrow(/still unmatched/);

      // The bank charged a fee the system never recorded: record and match it.
      const resolved = await rec.recordMissing(line2.id, { category: 'bank_fee', evidenceRef: 'statement PDF' }, preparer);
      expect(resolved.summary.unresolvedLines).toBe(0);
      expect(resolved.summary.difference.toFixed(2)).toBe('0.00');
      expect(resolved.summary.outstandingSystemEntries).toBe(1); // the uncleared cheque
      expect(resolved.summary.readyToSubmit).toBe(true);
      expect((await accounts.get(account.id)).balance).toBe('1365.00');

      // Maker cannot close their own work; a different person can.
      await rec.submit(statement.id, preparer);
      await expect(rec.approve(statement.id, preparer)).rejects.toBeInstanceOf(ForbiddenException);
      const closed = await rec.approve(statement.id, manager);
      expect(closed.status).toBe('CLOSED');
      expect(closed.systemBalanceAtClose?.toString()).toBe('1365');

      const entries = await prisma.ledgerEntry.findMany({ where: { accountId: account.id } });
      expect(entries.find((e) => e.id === received.id)?.reconciliation).toBe('RECONCILED');
      expect(entries.find((e) => e.id === cheque.id)?.reconciliation).toBe('UNMATCHED'); // carried forward

      // Period lock: nothing can be posted into a closed period; later dates still work.
      await expect(post(account.id, 'MONEY_IN', '1.00', '2026-11-15')).rejects.toThrow(/closed/);
      await expect(post(account.id, 'MONEY_IN', '1.00', '2026-12-02')).resolves.toBeDefined();

      // Closed statements cannot be edited, in the app or in the database.
      await expect(rec.unmatch(line1.id, preparer)).rejects.toBeInstanceOf(ConflictException);
      await expect(prisma.statementLine.update({ where: { id: line1.id }, data: { note: 'sneaky' } })).rejects.toThrow(/closed bank statement/);
    });

    it('a returned statement goes back to the preparer with the reviewer note', async () => {
      const { statement, received, line1, line2 } = await scenario();
      await rec.confirmMatches(statement.id, { matches: [{ lineId: line1.id, entryId: received.id }] }, preparer);
      await rec.recordMissing(line2.id, { category: 'bank_fee' }, preparer);
      await rec.submit(statement.id, preparer);
      // Work is frozen while awaiting review
      await expect(rec.unmatch(line1.id, preparer)).rejects.toBeInstanceOf(ConflictException);

      const returned = await rec.returnToPreparer(statement.id, { note: 'Attach the fee notice' }, manager);
      expect(returned.status).toBe('IN_PROGRESS');
      expect(returned.reviewNote).toBe('Attach the fee notice');
    });
  });

  describe('matching safety', () => {
    it('refuses an amount mismatch and an entry that is already matched', async () => {
      const { account, received, statement, line1 } = await scenario();
      const other = await post(account.id, 'MONEY_IN', '499.00', '2026-11-04');
      await expect(
        rec.confirmMatches(statement.id, { matches: [{ lineId: line1.id, entryId: other.id }] }, preparer),
      ).rejects.toThrow(/does not equal/);

      await rec.confirmMatches(statement.id, { matches: [{ lineId: line1.id, entryId: received.id }] }, preparer);

      // A second statement line cannot reuse the same entry.
      const second = await rec.importStatement(
        account.id,
        { periodStart: '2026-12-01', periodEnd: '2026-12-31', openingBalance: '1485.00', closingBalance: '1985.00', lines: [{ lineDate: '2026-12-02', description: 'dup', direction: 'MONEY_IN', amount: '500.00' }] },
        preparer,
      );
      await expect(
        rec.confirmMatches(second.id, { matches: [{ lineId: second.lines[0].id, entryId: received.id }] }, preparer),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('unmatching releases the entry so it can be matched again', async () => {
      const { received, statement, line1 } = await scenario();
      await rec.confirmMatches(statement.id, { matches: [{ lineId: line1.id, entryId: received.id }] }, preparer);
      await rec.unmatch(line1.id, preparer);
      const again = await rec.confirmMatches(statement.id, { matches: [{ lineId: line1.id, entryId: received.id }] }, preparer);
      expect(again.summary.matchedLines).toBe(1);
    });
  });

  describe('differences and adjustments', () => {
    it('blocks submission while the statement balance is unexplained', async () => {
      // Bank opened at 900 but the system opened at 1000: matched lines still leave 100 unexplained.
      const account = await newAccount('1000.00');
      const e = await post(account.id, 'MONEY_IN', '500.00', '2026-11-03', 'TXN-1');
      const st = await rec.importStatement(
        account.id,
        { ...NOV, openingBalance: '900.00', closingBalance: '1400.00', lines: [{ lineDate: '2026-11-04', description: 'Payment', reference: 'TXN-1', direction: 'MONEY_IN', amount: '500.00' }] },
        preparer,
      );
      const summary = await rec.confirmMatches(st.id, { matches: [{ lineId: st.lines[0].id, entryId: e.id }] }, preparer);
      expect(summary.summary.unresolvedLines).toBe(0);
      expect(summary.summary.difference.toFixed(2)).toBe('-100.00');
      await expect(rec.submit(st.id, preparer)).rejects.toThrow(/off by -100\.00/);
    });

    it('flags a line for investigation and resolves an unexplained one with an adjustment', async () => {
      const account = await newAccount('0.00');
      const st = await rec.importStatement(
        account.id,
        { ...NOV, openingBalance: '0.00', closingBalance: '-3.00', lines: [{ lineDate: '2026-11-04', description: 'Unknown debit', direction: 'MONEY_OUT', amount: '3.00' }] },
        preparer,
      );
      const flagged = await rec.flagDifference(st.lines[0].id, { note: 'Asking the bank' }, preparer);
      expect(flagged.lines[0].matchStatus).toBe('DIFFERENCE');

      const adjusted = await rec.adjustLine(st.lines[0].id, { reason: 'Bank confirmed small charge; written off' }, manager);
      expect(adjusted.summary.readyToSubmit).toBe(true);
      const entry = await prisma.ledgerEntry.findFirstOrThrow({ where: { accountId: account.id } });
      expect(entry.sourceModule).toBe('ADJUSTMENT');
    });
  });
  describe('closed periods stay closed', () => {
    /** Closes a statement with no lines whose only open item is the given outstanding entry total. */
    async function closePeriod(accountId: string, periodEnd: string, opening: string, closing: string) {
      const st = await rec.importStatement(accountId, { periodStart: '2026-11-01', periodEnd, openingBalance: opening, closingBalance: closing, lines: [] }, preparer);
      await rec.submit(st.id, preparer);
      return rec.approve(st.id, manager);
    }

    it('a reversal made after the period is closed lands on the first open day', async () => {
      const today = new Date().toISOString().slice(0, 10);
      const account = await newAccount('100.00');
      const entry = await post(account.id, 'MONEY_IN', '40.00', '2026-11-10');
      // 40 is in the system but not yet at the bank, so the bank still shows 100.
      const closed = await closePeriod(account.id, today, '100.00', '100.00');
      expect(closed.status).toBe('CLOSED');

      await accounts.reverseDirect(entry.id, { reason: 'Posted by mistake' }, manager);
      const reversal = await prisma.ledgerEntry.findFirstOrThrow({ where: { reversesEntryId: entry.id } });
      expect(reversal.entryDate.getTime()).toBeGreaterThan(new Date(today).getTime());

      // The closed period's balance did not move.
      const ledger = new LedgerService(prisma, new IdGeneratorService(prisma), { recordInTx: jest.fn() } as never);
      const atClose = await ledger.balanceOf(prisma, await prisma.financeAccount.findUniqueOrThrow({ where: { id: account.id } }), new Date(today));
      expect(atClose.toFixed(2)).toBe('140.00');
    });

    it('a transfer prepared before a period closed still completes, dated after it', async () => {
      const from = await newAccount('500.00');
      const to = await newAccount('0.00');
      const t = await transfers.create(
        { sourceAccountId: from.id, destinationAccountId: to.id, amountSent: '50.00', amountReceived: '50.00', transferDate: '2026-11-28' },
        preparer,
      );
      await closePeriod(from.id, '2026-11-30', '500.00', '500.00');

      const done = await transfers.confirm(t.id, preparer);
      expect(done.status).toBe('COMPLETED');
      const entries = await prisma.ledgerEntry.findMany({ where: { transferId: t.id } });
      expect(entries).toHaveLength(2);
      expect(new Set(entries.map((e) => e.entryDate.toISOString().slice(0, 10)))).toEqual(new Set(['2026-12-01']));
    });
  });

  describe('closing an account', () => {
    it('needs a closed final statement, no loose entries, and a note for leftover funds', async () => {
      const account = await newAccount('0.00');
      const received = await post(account.id, 'MONEY_IN', '100.00', '2026-11-03', 'TXN-1');

      // Activity but no reconciliation yet
      await expect(accounts.deactivate(account.id, { reason: 'Closing' }, manager)).rejects.toThrow(/final reconciliation/);

      const st = await rec.importStatement(
        account.id,
        { ...NOV, openingBalance: '0.00', closingBalance: '100.00', lines: [{ lineDate: '2026-11-04', description: 'Receipt', reference: 'TXN-1', direction: 'MONEY_IN', amount: '100.00' }] },
        preparer,
      );
      await rec.confirmMatches(st.id, { matches: [{ lineId: st.lines[0].id, entryId: received.id }] }, preparer);
      await rec.submit(st.id, preparer);
      await rec.approve(st.id, manager);

      // Reconciled, but 100.00 is still in the account
      await expect(accounts.deactivate(account.id, { reason: 'Closing' }, manager)).rejects.toThrow(/remaining funds/);
      const closed = await accounts.deactivate(account.id, { reason: 'Closing', remainingFundsNote: 'Withdrawn to the main account' }, manager);
      expect(closed.status).toBe('INACTIVE');
      expect(closed.closingBalance?.toString()).toBe('100');
    });

    it('is refused while an entry is unreconciled, even inside the reconciled period', async () => {
      const account = await newAccount('0.00');
      await post(account.id, 'MONEY_OUT', '20.00', '2026-11-10', 'CHQ-1'); // uncleared cheque
      const st = await rec.importStatement(account.id, { ...NOV, openingBalance: '0.00', closingBalance: '0.00', lines: [] }, preparer);
      await rec.submit(st.id, preparer);
      await rec.approve(st.id, manager);
      await expect(accounts.deactivate(account.id, { reason: 'Closing', remainingFundsNote: 'n/a' }, manager)).rejects.toThrow(/unreconciled/);
    });
  });

  describe('concurrent matching', () => {
    it('two people matching one line to different entries cannot both win', async () => {
      const account = await newAccount('0.00');
      const e1 = await post(account.id, 'MONEY_IN', '75.00', '2026-11-05', 'A');
      const e2 = await post(account.id, 'MONEY_IN', '75.00', '2026-11-05', 'B');
      const st = await rec.importStatement(
        account.id,
        { ...NOV, openingBalance: '0.00', closingBalance: '75.00', lines: [{ lineDate: '2026-11-05', description: 'Receipt', direction: 'MONEY_IN', amount: '75.00' }] },
        preparer,
      );
      const lineId = st.lines[0].id;

      const results = await Promise.allSettled([
        rec.confirmMatches(st.id, { matches: [{ lineId, entryId: e1.id }] }, preparer),
        rec.confirmMatches(st.id, { matches: [{ lineId, entryId: e2.id }] }, 'other-user'),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

      const line = await prisma.statementLine.findUniqueOrThrow({ where: { id: lineId } });
      const entries = await prisma.ledgerEntry.findMany({ where: { id: { in: [e1.id, e2.id] } } });
      // Exactly one entry is matched, and it is the one the line points at; the loser was released.
      expect(entries.filter((e) => e.reconciliation === 'MATCHED').map((e) => e.id)).toEqual([line.matchedEntryId]);
      expect(entries.filter((e) => e.reconciliation === 'UNMATCHED')).toHaveLength(1);
    });
  });

});
