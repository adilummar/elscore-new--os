import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  FinanceAccount,
  FinanceAccountStatus,
  LedgerDirection,
  LedgerEntry,
  LedgerEntryStatus,
  LedgerSourceModule,
  Prisma,
} from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';

export interface PostLedgerEntryInput {
  accountId: string;
  direction: LedgerDirection;
  amount: Prisma.Decimal.Value;
  entryDate: Date;
  description: string;
  sourceModule: LedgerSourceModule;
  sourceRecordType?: string;
  sourceRecordId?: string;
  category?: string;
  paymentMethod?: string;
  bankReference?: string;
  evidenceRef?: string;
  transferId?: string;
  /** Same key + same content returns the existing entry instead of posting twice. */
  idempotencyKey: string;
  actorUserId: string;
}

type Db = PrismaService | PrismaTxClient;

/** Entries are stored as whole days, so period checks must compare whole days too. */
const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * LedgerService — the only place that writes cash/bank movements.
 *
 * Rules (docs/finance/PLAN.md):
 *  - Entries are append-only. Corrections are reversal entries.
 *  - The posting account must be ACTIVE and the entry takes the account's currency.
 *  - Balances are always calculated from opening balance + entries, never stored.
 *
 * Other finance modules (income, expenses, payroll...) call postInTx() inside
 * their own transaction so the business record and the ledger entry commit together.
 */
@Injectable()
export class LedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
  ) {}

  async postInTx(tx: PrismaTxClient, input: PostLedgerEntryInput): Promise<LedgerEntry> {
    const amount = new Prisma.Decimal(input.amount);
    if (!amount.isFinite() || amount.lte(0)) {
      throw new BadRequestException('Ledger amount must be greater than zero');
    }
    if (amount.decimalPlaces() > 2) {
      throw new BadRequestException('Ledger amount cannot have more than 2 decimal places');
    }

    const existing = await tx.ledgerEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      const sameContent =
        existing.accountId === input.accountId &&
        existing.direction === input.direction &&
        existing.amount.equals(amount);
      if (!sameContent) {
        throw new ConflictException('Idempotency key was already used for a different ledger entry');
      }
      return existing;
    }

    const account = await tx.financeAccount.findUnique({ where: { id: input.accountId } });
    if (!account) throw new NotFoundException('Account not found');
    if (account.status !== FinanceAccountStatus.ACTIVE) {
      throw new BadRequestException('Inactive accounts cannot be used for new transactions');
    }
    if (startOfDay(input.entryDate) < account.openingBalanceDate) {
      throw new BadRequestException('Entry date is before the account opening balance date');
    }

    // Period lock: once a statement period is closed, nothing may be posted into it.
    const closedEnd = await this.closedThrough(tx, account.id);
    if (closedEnd && startOfDay(input.entryDate) <= closedEnd) {
      throw new BadRequestException(
        `The reconciled period up to ${closedEnd.toISOString().slice(0, 10)} is closed; use a later entry date`,
      );
    }

    const businessId = await this.idGenerator.nextIdInTx(tx, 'LDG');
    const entry = await tx.ledgerEntry.create({
      data: {
        businessId,
        accountId: account.id,
        direction: input.direction,
        amount,
        currency: account.currency,
        entryDate: input.entryDate,
        description: input.description,
        sourceModule: input.sourceModule,
        sourceRecordType: input.sourceRecordType,
        sourceRecordId: input.sourceRecordId,
        category: input.category,
        paymentMethod: input.paymentMethod,
        bankReference: input.bankReference,
        evidenceRef: input.evidenceRef,
        transferId: input.transferId,
        idempotencyKey: input.idempotencyKey,
        createdBy: input.actorUserId,
      },
    });

    await this.audit.recordInTx(tx, {
      entityType: 'LEDGER_ENTRY',
      entityId: entry.id,
      action: 'LEDGER_ENTRY_POSTED',
      actorUserId: input.actorUserId,
      newValue: {
        businessId,
        accountId: account.id,
        direction: input.direction,
        amount: amount.toFixed(2),
        currency: account.currency,
        sourceModule: input.sourceModule,
      },
    });

    return entry;
  }

  /** Last day of the latest closed (reconciled) period for the account, or null. */
  async closedThrough(db: Db, accountId: string): Promise<Date | null> {
    const closed = await db.bankStatement.findFirst({
      where: { accountId, status: 'CLOSED' },
      orderBy: { periodEnd: 'desc' },
      select: { periodEnd: true },
    });
    return closed?.periodEnd ?? null;
  }

  /**
   * The date an entry should carry if it must not land in a closed period:
   * `wanted`, or the day after the latest closed period if that is later.
   * Used for system-dated postings (reversals, confirmed transfers) so they
   * never fail or reopen a reconciled period.
   */
  async firstOpenDate(db: Db, accountIds: string[], wanted: Date): Promise<Date> {
    let date = startOfDay(wanted);
    for (const id of accountIds) {
      const end = await this.closedThrough(db, id);
      if (end && date <= end) date = new Date(end.getTime() + 86_400_000);
    }
    return date;
  }

  /**
   * Posts an opposite entry that cancels `entryId` and marks the original REVERSED.
   * Works on inactive accounts too, because corrections must always be possible.
   * Callers decide who may reverse which source module.
   */
  async reverseInTx(
    tx: PrismaTxClient,
    entryId: string,
    reason: string,
    actorUserId: string,
  ): Promise<LedgerEntry> {
    if (!reason?.trim()) throw new BadRequestException('A reversal reason is required');

    const original = await tx.ledgerEntry.findUnique({ where: { id: entryId } });
    if (!original) throw new NotFoundException('Ledger entry not found');
    if (original.reversesEntryId) throw new BadRequestException('A reversal entry cannot be reversed');
    if (original.status === LedgerEntryStatus.REVERSED) {
      throw new ConflictException('Ledger entry is already reversed');
    }

    // Claim the original first so two concurrent reversals cannot both succeed.
    const claimed = await tx.ledgerEntry.updateMany({
      where: { id: entryId, status: LedgerEntryStatus.POSTED },
      data: { status: LedgerEntryStatus.REVERSED },
    });
    if (claimed.count === 0) throw new ConflictException('Ledger entry is already reversed');

    const businessId = await this.idGenerator.nextIdInTx(tx, 'LDG');
    const reversal = await tx.ledgerEntry.create({
      data: {
        businessId,
        accountId: original.accountId,
        direction:
          original.direction === LedgerDirection.MONEY_IN ? LedgerDirection.MONEY_OUT : LedgerDirection.MONEY_IN,
        amount: original.amount,
        currency: original.currency,
        // Never inside a closed period: the reversal lands on the first open day instead.
        entryDate: await this.firstOpenDate(tx, [original.accountId], new Date()),
        description: `Reversal of ${original.businessId}: ${reason}`,
        sourceModule: original.sourceModule,
        sourceRecordType: original.sourceRecordType,
        sourceRecordId: original.sourceRecordId,
        category: original.category,
        status: LedgerEntryStatus.POSTED,
        reversesEntryId: original.id,
        reversalReason: reason,
        transferId: original.transferId,
        idempotencyKey: `reverse:${original.id}`,
        createdBy: actorUserId,
      },
    });

    await this.audit.recordInTx(tx, {
      entityType: 'LEDGER_ENTRY',
      entityId: original.id,
      action: 'LEDGER_ENTRY_REVERSED',
      actorUserId,
      reason,
      metadata: { reversalEntryId: reversal.id, reversalBusinessId: businessId },
    });

    return reversal;
  }

  /**
   * Balance of one account: opening balance (if effective by `asOf`) + money in - money out.
   * Reversed entries cancel out because their reversal rows are included.
   */
  async balanceOf(db: Db, account: Pick<FinanceAccount, 'id' | 'openingBalance' | 'openingBalanceDate'>, asOf?: Date) {
    const map = await this.balances(db, [account], asOf);
    return map.get(account.id) ?? new Prisma.Decimal(0);
  }

  async balances(
    db: Db,
    accounts: Array<Pick<FinanceAccount, 'id' | 'openingBalance' | 'openingBalanceDate'>>,
    asOf?: Date,
  ): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    if (accounts.length === 0) return result;

    const grouped = await db.ledgerEntry.groupBy({
      by: ['accountId', 'direction'],
      where: {
        accountId: { in: accounts.map((a) => a.id) },
        ...(asOf ? { entryDate: { lte: asOf } } : {}),
      },
      _sum: { amount: true },
    });

    for (const account of accounts) {
      const opening = !asOf || account.openingBalanceDate <= asOf ? account.openingBalance : new Prisma.Decimal(0);
      let total = new Prisma.Decimal(opening);
      for (const row of grouped) {
        if (row.accountId !== account.id) continue;
        const sum = row._sum.amount ?? new Prisma.Decimal(0);
        total = row.direction === LedgerDirection.MONEY_IN ? total.add(sum) : total.sub(sum);
      }
      result.set(account.id, total);
    }
    return result;
  }
}
