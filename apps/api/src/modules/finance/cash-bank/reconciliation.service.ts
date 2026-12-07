import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  BankStatement,
  LedgerDirection,
  LedgerSourceModule,
  Prisma,
  ReconciliationStatus,
  StatementLine,
  StatementLineMatch,
  StatementStatus,
} from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';

import {
  AdjustLineDto,
  ConfirmMatchesDto,
  FlagLineDto,
  ImportStatementDto,
  RecordMissingDto,
  ReturnStatementDto,
} from './dto/cash-bank.dto';
import { LedgerService } from './ledger.service';
import { computeReconciliation, parseStatementCsv, scoreCandidate } from './reconciliation.util';

const OPEN_FOR_MATCH: ReconciliationStatus[] = [ReconciliationStatus.UNMATCHED, ReconciliationStatus.DIFFERENCE];
const DAY = 86_400_000;

const signed = (direction: LedgerDirection, amount: Prisma.Decimal) =>
  direction === LedgerDirection.MONEY_IN ? amount : amount.neg();

/**
 * Bank reconciliation.
 *  - Executive imports a statement, confirms matches, records genuinely missing items
 *    and submits. Finance Manager reviews and closes (a different person).
 *  - The system only SUGGESTS matches; nothing is matched without a human confirming.
 *  - Reconciliation never edits source records. Missing items become new ledger entries;
 *    write-offs become approved ADJUSTMENT entries.
 *  - Closing a period locks it: nothing can be posted into it afterwards.
 */
@Injectable()
export class ReconciliationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
  ) {}

  parseCsv(csv: string) {
    return parseStatementCsv(csv);
  }

  // ── Import ──────────────────────────────────────────────────────────────────

  async importStatement(accountId: string, dto: ImportStatementDto, actorUserId: string) {
    const account = await this.prisma.financeAccount.findUnique({ where: { id: accountId } });
    if (!account) throw new NotFoundException('Account not found');

    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);
    if (periodStart > periodEnd) throw new BadRequestException('Period start must be on or before period end');

    const opening = new Prisma.Decimal(dto.openingBalance);
    const closing = new Prisma.Decimal(dto.closingBalance);

    let net = new Prisma.Decimal(0);
    dto.lines.forEach((line, i) => {
      const date = new Date(line.lineDate);
      if (date < periodStart || date > periodEnd) {
        throw new BadRequestException(`Line ${i + 1} is dated outside the statement period`);
      }
      const amount = new Prisma.Decimal(line.amount);
      if (amount.lte(0)) throw new BadRequestException(`Line ${i + 1} amount must be greater than zero`);
      net = net.add(signed(line.direction, amount));
    });
    const lineGap = closing.sub(opening.add(net));
    if (!lineGap.isZero()) {
      throw new BadRequestException(
        `Statement lines do not add up to its balances (off by ${lineGap.toFixed(2)}). Check for missing or duplicated lines.`,
      );
    }

    const overlap = await this.prisma.bankStatement.findFirst({
      where: { accountId, periodStart: { lte: periodEnd }, periodEnd: { gte: periodStart } },
      select: { businessId: true },
    });
    if (overlap) throw new ConflictException(`This period overlaps statement ${overlap.businessId} for the same account`);

    const previous = await this.prisma.bankStatement.findFirst({
      where: { accountId, status: StatementStatus.CLOSED, periodEnd: { lt: periodStart } },
      orderBy: { periodEnd: 'desc' },
    });
    const warnings: string[] = [];
    if (previous && !previous.closingBalance.equals(opening)) {
      warnings.push(
        `Opening balance ${opening.toFixed(2)} differs from the previous closed statement's closing balance ${previous.closingBalance.toFixed(2)}`,
      );
    }

    const statement = await this.prisma.$transaction(async (tx) => {
      const businessId = await this.idGenerator.nextIdInTx(tx, 'STM');
      const created = await tx.bankStatement.create({
        data: {
          businessId,
          accountId,
          periodStart,
          periodEnd,
          openingBalance: opening,
          closingBalance: closing,
          importedBy: actorUserId,
          lines: {
            create: dto.lines.map((l, i) => ({
              rowNumber: i + 1,
              lineDate: new Date(l.lineDate),
              description: l.description.trim(),
              reference: l.reference?.trim() || null,
              direction: l.direction,
              amount: new Prisma.Decimal(l.amount),
            })),
          },
        },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'BANK_STATEMENT',
        entityId: created.id,
        action: 'STATEMENT_IMPORTED',
        actorUserId,
        newValue: { businessId, account: account.businessId, lines: dto.lines.length, closingBalance: closing.toFixed(2) },
      });
      return created;
    });

    return { ...(await this.getStatement(statement.id)), warnings };
  }

  // ── Read ────────────────────────────────────────────────────────────────────

  /** Statements across all accounts (for the Finance home inbox and reconciliation overview). */
  listAll(status?: StatementStatus) {
    return this.prisma.bankStatement.findMany({
      where: status ? { status } : {},
      orderBy: [{ periodEnd: 'desc' }, { importedAt: 'desc' }],
      take: 200,
      include: { account: { select: { id: true, name: true, currency: true } } },
    });
  }

  listStatements(accountId: string, status?: StatementStatus) {
    return this.prisma.bankStatement.findMany({
      where: { accountId, ...(status ? { status } : {}) },
      orderBy: { periodEnd: 'desc' },
    });
  }

  async getStatement(id: string) {
    const statement = await this.prisma.bankStatement.findUnique({
      where: { id },
      include: {
        lines: {
          orderBy: { rowNumber: 'asc' },
          include: { matchedEntry: { select: { id: true, businessId: true, description: true, entryDate: true, sourceModule: true } } },
        },
      },
    });
    if (!statement) throw new NotFoundException('Statement not found');
    return { ...statement, summary: await this.summarise(this.prisma, statement, statement.lines) };
  }

  /** Suggested ledger entries for each line that still needs a match. Never auto-applied. */
  async suggestions(id: string, windowDays = 10) {
    const statement = await this.getOrThrow(id);
    const lines = await this.prisma.statementLine.findMany({
      where: { statementId: id, matchStatus: { not: StatementLineMatch.MATCHED } },
      orderBy: { rowNumber: 'asc' },
    });
    if (lines.length === 0) return [];

    const from = new Date(statement.periodStart.getTime() - windowDays * DAY);
    const candidates = await this.prisma.ledgerEntry.findMany({
      where: {
        accountId: statement.accountId,
        reconciliation: { in: OPEN_FOR_MATCH },
        entryDate: { gte: from, lte: statement.periodEnd },
      },
      select: { id: true, businessId: true, direction: true, amount: true, entryDate: true, bankReference: true, description: true },
    });

    const taken = new Set<string>();
    return lines.map((line) => {
      const matches = candidates
        .filter(
          (c) =>
            c.direction === line.direction &&
            c.amount.equals(line.amount) &&
            Math.abs(c.entryDate.getTime() - line.lineDate.getTime()) <= windowDays * DAY,
        )
        .map((c) => ({ entry: c, score: scoreCandidate(line, c) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
      // The best candidate is only marked as the pick once, so "accept all" cannot double-use an entry.
      const best = matches.find((m) => !taken.has(m.entry.id));
      if (best) taken.add(best.entry.id);
      return {
        lineId: line.id,
        rowNumber: line.rowNumber,
        suggestedEntryId: best?.entry.id ?? null,
        candidates: matches.map((m) => ({
          entryId: m.entry.id,
          businessId: m.entry.businessId,
          description: m.entry.description,
          entryDate: m.entry.entryDate,
          score: m.score,
        })),
      };
    });
  }

  // ── Matching ────────────────────────────────────────────────────────────────

  async confirmMatches(id: string, dto: ConfirmMatchesDto, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const statement = await this.editableStatement(tx, id);
      const seenLines = new Set<string>();
      const seenEntries = new Set<string>();

      for (const pair of dto.matches) {
        if (seenLines.has(pair.lineId) || seenEntries.has(pair.entryId)) {
          throw new BadRequestException('Each line and each entry can appear only once in a request');
        }
        seenLines.add(pair.lineId);
        seenEntries.add(pair.entryId);

        const line = await tx.statementLine.findFirst({ where: { id: pair.lineId, statementId: id } });
        if (!line) throw new NotFoundException(`Statement line ${pair.lineId} not found`);
        await this.applyMatch(tx, statement, line, pair.entryId, actorUserId);
      }
      await this.audit.recordInTx(tx, {
        entityType: 'BANK_STATEMENT',
        entityId: id,
        action: 'STATEMENT_MATCHES_CONFIRMED',
        actorUserId,
        metadata: { count: dto.matches.length },
      });
      return this.freshSummary(tx, id);
    });
  }

  async unmatch(lineId: string, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const line = await this.lineOrThrow(tx, lineId);
      await this.editableStatement(tx, line.statementId);
      if (line.matchStatus !== StatementLineMatch.MATCHED || !line.matchedEntryId) {
        throw new BadRequestException('This line is not matched');
      }
      await tx.ledgerEntry.update({ where: { id: line.matchedEntryId }, data: { reconciliation: ReconciliationStatus.UNMATCHED } });
      await tx.statementLine.update({
        where: { id: lineId },
        data: { matchStatus: StatementLineMatch.UNMATCHED, matchedEntryId: null, matchedBy: null, matchedAt: null },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'BANK_STATEMENT',
        entityId: line.statementId,
        action: 'STATEMENT_LINE_UNMATCHED',
        actorUserId,
        metadata: { lineId, entryId: line.matchedEntryId },
      });
      return this.freshSummary(tx, line.statementId);
    });
  }

  /** Marks a line as needing investigation (amount, date or reference does not agree). */
  async flagDifference(lineId: string, dto: FlagLineDto, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const line = await this.lineOrThrow(tx, lineId);
      await this.editableStatement(tx, line.statementId);
      if (line.matchStatus === StatementLineMatch.MATCHED) throw new BadRequestException('Unmatch the line first');
      await tx.statementLine.update({ where: { id: lineId }, data: { matchStatus: StatementLineMatch.DIFFERENCE, note: dto.note } });
      await this.audit.recordInTx(tx, {
        entityType: 'BANK_STATEMENT',
        entityId: line.statementId,
        action: 'STATEMENT_LINE_FLAGGED',
        actorUserId,
        reason: dto.note,
        metadata: { lineId },
      });
      return this.freshSummary(tx, line.statementId);
    });
  }

  /** The bank shows a valid item the system never recorded: record it, then match it. */
  async recordMissing(lineId: string, dto: RecordMissingDto, actorUserId: string) {
    return this.resolveByPosting(lineId, actorUserId, {
      sourceModule: LedgerSourceModule.DIRECT,
      category: dto.category.trim().toUpperCase(),
      evidenceRef: dto.evidenceRef,
      action: 'STATEMENT_MISSING_ITEM_RECORDED',
    });
  }

  /** Write-off / approved adjustment for a line that cannot be explained otherwise. Manager only. */
  async adjustLine(lineId: string, dto: AdjustLineDto, actorUserId: string) {
    return this.resolveByPosting(lineId, actorUserId, {
      sourceModule: LedgerSourceModule.ADJUSTMENT,
      category: 'ADJUSTMENT',
      reason: dto.reason,
      action: 'STATEMENT_ADJUSTMENT_POSTED',
    });
  }

  // ── Review & close ──────────────────────────────────────────────────────────

  async submit(id: string, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.editableStatement(tx, id);
      const summary = await this.freshSummary(tx, id);
      this.assertReady(summary.summary);
      await tx.bankStatement.update({
        where: { id },
        data: { status: StatementStatus.PENDING_REVIEW, preparedBy: actorUserId, preparedAt: new Date(), reviewNote: null },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'BANK_STATEMENT',
        entityId: id,
        action: 'STATEMENT_SUBMITTED_FOR_REVIEW',
        actorUserId,
      });
      return this.freshSummary(tx, id);
    });
  }

  async returnToPreparer(id: string, dto: ReturnStatementDto, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.bankStatement.updateMany({
        where: { id, status: StatementStatus.PENDING_REVIEW },
        data: { status: StatementStatus.IN_PROGRESS, reviewNote: dto.note },
      });
      if (claimed.count === 0) throw new ConflictException('Only statements pending review can be returned');
      await this.audit.recordInTx(tx, {
        entityType: 'BANK_STATEMENT',
        entityId: id,
        action: 'STATEMENT_RETURNED',
        actorUserId,
        reason: dto.note,
      });
      return this.freshSummary(tx, id);
    });
  }

  /** Closes the period. Reviewer must differ from the preparer; the check is re-run, not trusted. */
  async approve(id: string, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const statement = await tx.bankStatement.findUnique({ where: { id }, include: { lines: true } });
      if (!statement) throw new NotFoundException('Statement not found');
      if (statement.status !== StatementStatus.PENDING_REVIEW) {
        throw new ConflictException('Only statements pending review can be closed');
      }
      if (statement.preparedBy === actorUserId) {
        throw new ForbiddenException('A reconciliation cannot be closed by the person who prepared it');
      }

      const summary = await this.summarise(tx, statement, statement.lines);
      this.assertReady(summary);

      const matchedIds = statement.lines.map((l) => l.matchedEntryId).filter((v): v is string => !!v);
      await tx.ledgerEntry.updateMany({
        where: { id: { in: matchedIds } },
        data: { reconciliation: ReconciliationStatus.RECONCILED },
      });

      const claimed = await tx.bankStatement.updateMany({
        where: { id, status: StatementStatus.PENDING_REVIEW },
        data: {
          status: StatementStatus.CLOSED,
          reviewedBy: actorUserId,
          closedAt: new Date(),
          systemBalanceAtClose: summary.systemBalance,
        },
      });
      if (claimed.count === 0) throw new ConflictException('Statement was already closed');

      await this.audit.recordInTx(tx, {
        entityType: 'BANK_STATEMENT',
        entityId: id,
        action: 'STATEMENT_PERIOD_CLOSED',
        actorUserId,
        newValue: { systemBalance: summary.systemBalance.toFixed(2), reconciledEntries: matchedIds.length },
      });
      return this.freshSummary(tx, id);
    });
  }

  // ── Internals ───────────────────────────────────────────────────────────────

  private async applyMatch(tx: PrismaTxClient, statement: BankStatement, line: StatementLine, entryId: string, actorUserId: string) {
    if (line.matchStatus === StatementLineMatch.MATCHED) {
      throw new ConflictException(`Line ${line.rowNumber} is already matched`);
    }
    const entry = await tx.ledgerEntry.findUnique({ where: { id: entryId } });
    if (!entry) throw new NotFoundException('Ledger entry not found');
    if (entry.accountId !== statement.accountId) throw new BadRequestException('Entry belongs to a different account');
    if (entry.direction !== line.direction) {
      throw new BadRequestException(`Line ${line.rowNumber}: money in/out does not agree with the entry`);
    }
    if (!entry.amount.equals(line.amount)) {
      throw new BadRequestException(
        `Line ${line.rowNumber}: amount ${line.amount.toFixed(2)} does not equal entry ${entry.amount.toFixed(2)}. Flag it as a difference instead.`,
      );
    }
    if (entry.entryDate > statement.periodEnd) {
      throw new BadRequestException(`Line ${line.rowNumber}: entry is dated after the statement period`);
    }
    // Claim the entry atomically: two people matching it at once cannot both win.
    const claimed = await tx.ledgerEntry.updateMany({
      where: { id: entryId, reconciliation: { in: OPEN_FOR_MATCH } },
      data: { reconciliation: ReconciliationStatus.MATCHED },
    });
    if (claimed.count === 0) throw new ConflictException(`Entry ${entry.businessId} is already matched or reconciled`);

    // Claim the line atomically too. Without this, two people matching the same line to
    // different entries would both succeed and leave the first entry matched to nothing.
    // Throwing rolls the whole transaction back, which also releases the entry claim above.
    const lineClaimed = await tx.statementLine.updateMany({
      where: { id: line.id, matchStatus: { not: StatementLineMatch.MATCHED } },
      data: { matchStatus: StatementLineMatch.MATCHED, matchedEntryId: entryId, matchedBy: actorUserId, matchedAt: new Date() },
    });
    if (lineClaimed.count === 0) throw new ConflictException(`Line ${line.rowNumber} was just matched by someone else`);
  }

  private async resolveByPosting(
    lineId: string,
    actorUserId: string,
    opts: { sourceModule: LedgerSourceModule; category: string; evidenceRef?: string; reason?: string; action: string },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const line = await this.lineOrThrow(tx, lineId);
      const statement = await this.editableStatement(tx, line.statementId);
      if (line.matchStatus === StatementLineMatch.MATCHED) throw new ConflictException('This line is already matched');

      const entry = await this.ledger.postInTx(tx, {
        accountId: statement.accountId,
        direction: line.direction,
        amount: line.amount,
        entryDate: line.lineDate,
        description: opts.reason ? `${line.description} (adjustment: ${opts.reason})` : line.description,
        sourceModule: opts.sourceModule,
        sourceRecordType: 'STATEMENT_LINE',
        sourceRecordId: line.id,
        category: opts.category,
        bankReference: line.reference ?? undefined,
        evidenceRef: [`Statement ${statement.businessId} line ${line.rowNumber}`, opts.evidenceRef].filter(Boolean).join(' | '),
        idempotencyKey: `stmtline:${line.id}:${opts.sourceModule}`,
        actorUserId,
      });
      await this.applyMatch(tx, statement, line, entry.id, actorUserId);
      await this.audit.recordInTx(tx, {
        entityType: 'BANK_STATEMENT',
        entityId: statement.id,
        action: opts.action,
        actorUserId,
        reason: opts.reason,
        metadata: { lineId, entryId: entry.id, amount: line.amount.toFixed(2) },
      });
      return this.freshSummary(tx, statement.id);
    });
  }

  private assertReady(summary: { difference: Prisma.Decimal; unresolvedLines: number }) {
    if (summary.unresolvedLines > 0) {
      throw new BadRequestException(`${summary.unresolvedLines} statement line(s) are still unmatched or flagged`);
    }
    if (!summary.difference.isZero()) {
      throw new BadRequestException(
        `The statement balance is still off by ${summary.difference.toFixed(2)}. Investigate before submitting.`,
      );
    }
  }

  private async summarise(db: PrismaTxClient | PrismaService, statement: BankStatement, lines: StatementLine[]) {
    const account = await db.financeAccount.findUniqueOrThrow({ where: { id: statement.accountId } });
    const systemBalance = await this.ledger.balanceOf(db, account, statement.periodEnd);

    const pendingSystem = await db.ledgerEntry.groupBy({
      by: ['direction'],
      where: { accountId: statement.accountId, entryDate: { lte: statement.periodEnd }, reconciliation: { in: OPEN_FOR_MATCH } },
      _sum: { amount: true },
      _count: true,
    });
    let unmatchedSystemNet = new Prisma.Decimal(0);
    let unmatchedSystemCount = 0;
    for (const row of pendingSystem) {
      unmatchedSystemNet = unmatchedSystemNet.add(signed(row.direction, row._sum.amount ?? new Prisma.Decimal(0)));
      unmatchedSystemCount += row._count;
    }

    let unmatchedLinesNet = new Prisma.Decimal(0);
    let unresolvedLines = 0;
    let matchedLines = 0;
    for (const line of lines) {
      if (line.matchStatus === StatementLineMatch.MATCHED) matchedLines++;
      else {
        unresolvedLines++;
        unmatchedLinesNet = unmatchedLinesNet.add(signed(line.direction, line.amount));
      }
    }

    const { expectedBankBalance, difference } = computeReconciliation({
      statementClosing: statement.closingBalance,
      systemBalance,
      unmatchedSystemNet,
      unmatchedLinesNet,
    });

    return {
      statementClosing: statement.closingBalance,
      systemBalance,
      expectedBankBalance,
      difference,
      totalLines: lines.length,
      matchedLines,
      unresolvedLines,
      /** Entries in the system the bank has not shown yet (e.g. uncleared items); carried forward. */
      outstandingSystemEntries: unmatchedSystemCount,
      outstandingSystemNet: unmatchedSystemNet,
      readyToSubmit: unresolvedLines === 0 && difference.isZero(),
    };
  }

  private async freshSummary(db: PrismaTxClient | PrismaService, id: string) {
    const statement = await db.bankStatement.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { rowNumber: 'asc' } } } });
    return { ...statement, summary: await this.summarise(db, statement, statement.lines) };
  }

  private async getOrThrow(id: string) {
    const statement = await this.prisma.bankStatement.findUnique({ where: { id } });
    if (!statement) throw new NotFoundException('Statement not found');
    return statement;
  }

  private async lineOrThrow(tx: PrismaTxClient, lineId: string) {
    const line = await tx.statementLine.findUnique({ where: { id: lineId } });
    if (!line) throw new NotFoundException('Statement line not found');
    return line;
  }

  /** Statements can be worked on only while In Progress. */
  private async editableStatement(tx: PrismaTxClient, id: string) {
    const statement = await tx.bankStatement.findUnique({ where: { id } });
    if (!statement) throw new NotFoundException('Statement not found');
    if (statement.status !== StatementStatus.IN_PROGRESS) {
      throw new ConflictException(
        statement.status === StatementStatus.CLOSED
          ? 'This period is closed'
          : 'This statement is awaiting review; return it to make changes',
      );
    }
    return statement;
  }
}
