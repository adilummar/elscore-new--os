import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  BorrowingDirection,
  BorrowingMovementKind,
  BorrowingMovementStatus,
  BorrowingStatus,
  Currency,
  FinanceAccountStatus,
  LedgerDirection,
  LedgerSourceModule,
  Prisma,
} from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';
import { LedgerService } from '../cash-bank/ledger.service';

import { CreateBorrowingDto, ListBorrowingsQueryDto, RecordRepaymentDto, ReverseMovementDto, UpdateBorrowingDto } from './dto/borrowing.dto';

const include = {
  movements: {
    orderBy: [{ movementDate: 'asc' }, { createdAt: 'asc' }],
    include: { account: { select: { id: true, name: true, businessId: true } }, ledgerEntry: { select: { id: true, businessId: true, entryDate: true } } },
  },
} satisfies Prisma.BorrowingInclude;

type BorrowingRow = Prisma.BorrowingGetPayload<{ include: typeof include }>;
type Money = Record<string, string>;

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const ZERO = new Prisma.Decimal(0);

/** Which way the money moves in the account, for the start and for a repayment. */
function ledgerDirection(direction: BorrowingDirection, kind: BorrowingMovementKind): LedgerDirection {
  const moneyIn = (direction === BorrowingDirection.BORROWED) === (kind === BorrowingMovementKind.START);
  return moneyIn ? LedgerDirection.MONEY_IN : LedgerDirection.MONEY_OUT;
}

const CATEGORY: Record<BorrowingDirection, Record<BorrowingMovementKind, string>> = {
  BORROWED: { START: 'BORROWED', REPAYMENT: 'BORROWING_REPAID' },
  LENT: { START: 'LENT', REPAYMENT: 'LENDING_RECEIVED_BACK' },
};

/** Started minus repaid, counting only posted movements. */
export function outstandingOf(movements: ReadonlyArray<{ kind: BorrowingMovementKind; status: BorrowingMovementStatus; amount: Prisma.Decimal }>) {
  let started = ZERO;
  let repaid = ZERO;
  for (const m of movements) {
    if (m.status !== BorrowingMovementStatus.POSTED) continue;
    if (m.kind === BorrowingMovementKind.START) started = started.add(m.amount);
    else repaid = repaid.add(m.amount);
  }
  return { started, repaid, outstanding: Prisma.Decimal.max(started.sub(repaid), 0) };
}

/**
 * Borrowing & Lending (no interest). Money the company borrowed is a liability; money it lent is an asset.
 * Neither is income or an expense: the start and each repayment only move money through an account (LedgerService),
 * and what is still owed is the start amount minus posted repayments. Mistakes are reversed, never edited.
 */
@Injectable()
export class BorrowingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
  ) {}

  private shape(b: BorrowingRow, today = startOfDay(new Date())) {
    const { repaid, outstanding } = outstandingOf(b.movements);
    const overdue = b.status === BorrowingStatus.OPEN && !!b.expectedReturnDate && b.expectedReturnDate < today && outstanding.gt(0);
    return {
      id: b.id,
      businessId: b.businessId,
      direction: b.direction,
      partyName: b.partyName,
      partyContact: b.partyContact,
      amount: b.amount.toFixed(2),
      currency: b.currency,
      startDate: b.startDate,
      expectedReturnDate: b.expectedReturnDate,
      isOpeningBalance: b.isOpeningBalance,
      notes: b.notes,
      evidenceRef: b.evidenceRef,
      status: b.status,
      repaid: repaid.toFixed(2),
      outstanding: outstanding.toFixed(2),
      overdue,
      createdBy: b.createdBy,
      createdAt: b.createdAt,
      movements: b.movements.map((m) => ({
        id: m.id,
        kind: m.kind,
        amount: m.amount.toFixed(2),
        date: m.movementDate,
        direction: m.accountId ? ledgerDirection(b.direction, m.kind) : null,
        account: m.account ? { id: m.account.id, name: m.account.name, businessId: m.account.businessId } : null,
        ledgerEntry: m.ledgerEntry ? { id: m.ledgerEntry.id, businessId: m.ledgerEntry.businessId, entryDate: m.ledgerEntry.entryDate } : null,
        paymentMethod: m.paymentMethod,
        reference: m.reference,
        note: m.note,
        status: m.status,
        reversedBy: m.reversedBy,
        reversedAt: m.reversedAt,
        reversalReason: m.reversalReason,
        createdBy: m.createdBy,
        createdAt: m.createdAt,
      })),
    };
  }

  private async activeAccount(tx: PrismaTxClient, accountId: string, currency: Currency) {
    const account = await tx.financeAccount.findUnique({ where: { id: accountId } });
    if (!account) throw new NotFoundException('Account not found');
    if (account.status !== FinanceAccountStatus.ACTIVE) throw new BadRequestException('That account is closed');
    if (account.currency !== currency) throw new BadRequestException(`This is in ${currency}; use a ${currency} account`);
    return account;
  }

  private notInFuture(date: Date, what: string) {
    if (date > startOfDay(new Date())) throw new BadRequestException(`${what} cannot be in the future`);
  }

  async create(dto: CreateBorrowingDto, userId: string) {
    const amount = new Prisma.Decimal(dto.amount);
    if (amount.lte(0)) throw new BadRequestException('The amount must be more than zero');
    const partyName = dto.partyName.trim();
    if (!partyName) throw new BadRequestException('Say who the money is from or to');
    const startDate = day(dto.startDate);
    this.notInFuture(startDate, 'The date');
    const expected = dto.expectedReturnDate ? day(dto.expectedReturnDate) : null;
    if (expected && expected < startDate) throw new BadRequestException('The expected return date is before the start date');
    if (!dto.openingBalance && !dto.accountId) throw new BadRequestException('Choose the account the money moved through');
    const key = `borrowing:${dto.idempotencyKey}`;

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.borrowing.findUnique({ where: { idempotencyKey: key }, include });
      if (existing) {
        if (existing.direction !== dto.direction || !existing.amount.equals(amount) || existing.currency !== dto.currency) {
          throw new ConflictException('This form was already used for a different record; reopen it and try again');
        }
        return this.shape(existing);
      }

      const account = dto.openingBalance ? null : await this.activeAccount(tx, dto.accountId!, dto.currency);
      const businessId = await this.idGenerator.nextIdInTx(tx, 'BRW');
      const borrowing = await tx.borrowing.create({
        data: {
          businessId,
          direction: dto.direction,
          partyName,
          partyContact: dto.partyContact?.trim() || null,
          amount,
          currency: dto.currency,
          startDate,
          expectedReturnDate: expected,
          isOpeningBalance: dto.openingBalance,
          notes: dto.notes?.trim() || null,
          evidenceRef: dto.evidenceRef?.trim() || null,
          idempotencyKey: key,
          createdBy: userId,
        },
      });

      let ledgerEntryId: string | null = null;
      if (account) {
        const words = dto.direction === BorrowingDirection.BORROWED ? `Borrowed from ${partyName}` : `Lent to ${partyName}`;
        const entry = await this.ledger.postInTx(tx, {
          accountId: account.id,
          direction: ledgerDirection(dto.direction, BorrowingMovementKind.START),
          amount,
          entryDate: await this.ledger.firstOpenDate(tx, [account.id], startDate),
          description: `${businessId}: ${words}`.slice(0, 500),
          sourceModule: LedgerSourceModule.BORROWING,
          sourceRecordType: 'BORROWING',
          sourceRecordId: borrowing.id,
          category: CATEGORY[dto.direction].START,
          paymentMethod: dto.paymentMethod,
          bankReference: dto.reference?.trim() || undefined,
          evidenceRef: dto.evidenceRef?.trim() || undefined,
          idempotencyKey: `${key}:start`,
          actorUserId: userId,
        });
        ledgerEntryId = entry.id;
      }

      await tx.borrowingMovement.create({
        data: {
          borrowingId: borrowing.id,
          kind: BorrowingMovementKind.START,
          amount,
          movementDate: startDate,
          accountId: account?.id ?? null,
          ledgerEntryId,
          paymentMethod: account ? dto.paymentMethod ?? null : null,
          reference: account ? dto.reference?.trim() || null : null,
          note: dto.openingBalance ? 'Opening balance: already owed before it was entered here' : null,
          idempotencyKey: `${key}:start`,
          createdBy: userId,
        },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'BORROWING',
        entityId: borrowing.id,
        action: dto.openingBalance ? 'BORROWING_OPENING_BALANCE_RECORDED' : 'BORROWING_RECORDED',
        actorUserId: userId,
        newValue: {
          businessId,
          direction: dto.direction,
          amount: amount.toFixed(2),
          currency: dto.currency,
          account: account?.businessId ?? null,
        },
      });

      return this.shape(await tx.borrowing.findUniqueOrThrow({ where: { id: borrowing.id }, include }));
    });
  }

  async recordRepayment(id: string, dto: RecordRepaymentDto, userId: string) {
    const amount = new Prisma.Decimal(dto.amount);
    if (amount.lte(0)) throw new BadRequestException('The amount must be more than zero');
    const date = day(dto.date);
    this.notInFuture(date, 'The date');
    const key = `borrowing-repayment:${dto.idempotencyKey}`;

    return this.prisma.$transaction(async (tx) => {
      const already = await tx.borrowingMovement.findUnique({ where: { idempotencyKey: key } });
      if (already) {
        if (already.borrowingId !== id || !already.amount.equals(amount)) {
          throw new ConflictException('This form was already used for a different repayment; reopen it and try again');
        }
        return this.shape(await tx.borrowing.findUniqueOrThrow({ where: { id }, include }));
      }

      // Lock the borrowing so two repayments are checked one after the other.
      await tx.$queryRaw`SELECT id FROM borrowings WHERE id = ${id} FOR UPDATE`;
      const borrowing = await tx.borrowing.findUnique({ where: { id }, include });
      if (!borrowing) throw new NotFoundException('Record not found');
      if (borrowing.status !== BorrowingStatus.OPEN) {
        throw new ConflictException(borrowing.status === BorrowingStatus.SETTLED ? 'This is already fully paid back' : 'This record was cancelled');
      }
      if (date < borrowing.startDate) throw new BadRequestException('A repayment cannot be dated before the start');
      const { outstanding } = outstandingOf(borrowing.movements);
      if (amount.gt(outstanding)) {
        throw new BadRequestException(`Only ${outstanding.toFixed(2)} ${borrowing.currency} is still owed`);
      }
      const account = await this.activeAccount(tx, dto.accountId, borrowing.currency);

      const words = borrowing.direction === BorrowingDirection.BORROWED ? `Paid back to ${borrowing.partyName}` : `Received back from ${borrowing.partyName}`;
      const entry = await this.ledger.postInTx(tx, {
        accountId: account.id,
        direction: ledgerDirection(borrowing.direction, BorrowingMovementKind.REPAYMENT),
        amount,
        entryDate: await this.ledger.firstOpenDate(tx, [account.id], date),
        description: `${borrowing.businessId}: ${words}`.slice(0, 500),
        sourceModule: LedgerSourceModule.BORROWING,
        sourceRecordType: 'BORROWING',
        sourceRecordId: borrowing.id,
        category: CATEGORY[borrowing.direction].REPAYMENT,
        paymentMethod: dto.paymentMethod,
        bankReference: dto.reference?.trim() || undefined,
        idempotencyKey: key,
        actorUserId: userId,
      });

      await tx.borrowingMovement.create({
        data: {
          borrowingId: borrowing.id,
          kind: BorrowingMovementKind.REPAYMENT,
          amount,
          movementDate: date,
          accountId: account.id,
          ledgerEntryId: entry.id,
          paymentMethod: dto.paymentMethod ?? null,
          reference: dto.reference?.trim() || null,
          note: dto.note?.trim() || null,
          idempotencyKey: key,
          createdBy: userId,
        },
      });

      const left = outstanding.sub(amount);
      if (left.isZero()) {
        await tx.borrowing.update({ where: { id }, data: { status: BorrowingStatus.SETTLED } });
      }

      await this.audit.recordInTx(tx, {
        entityType: 'BORROWING',
        entityId: borrowing.id,
        action: 'BORROWING_REPAYMENT_RECORDED',
        actorUserId: userId,
        newValue: { amount: amount.toFixed(2), currency: borrowing.currency, account: account.businessId, outstanding: left.toFixed(2) },
      });

      return this.shape(await tx.borrowing.findUniqueOrThrow({ where: { id }, include }));
    });
  }

  /**
   * Undo one movement. A repayment reopens a settled record; the start cancels the whole record and is only allowed
   * once every repayment has been reversed. Money that moved is reversed in the ledger as well.
   */
  async reverseMovement(id: string, movementId: string, dto: ReverseMovementDto, userId: string) {
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('Say why this is being reversed');

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM borrowings WHERE id = ${id} FOR UPDATE`;
      const borrowing = await tx.borrowing.findUnique({ where: { id }, include });
      if (!borrowing) throw new NotFoundException('Record not found');
      const movement = borrowing.movements.find((m) => m.id === movementId);
      if (!movement) throw new NotFoundException('Movement not found');
      if (movement.status !== BorrowingMovementStatus.POSTED) throw new ConflictException('This was already reversed');

      if (movement.kind === BorrowingMovementKind.START) {
        const liveRepayments = borrowing.movements.some((m) => m.kind === BorrowingMovementKind.REPAYMENT && m.status === BorrowingMovementStatus.POSTED);
        if (liveRepayments) throw new BadRequestException('Reverse the repayments first, then the start');
      }

      if (movement.ledgerEntryId) {
        await this.ledger.reverseInTx(tx, movement.ledgerEntryId, `${borrowing.businessId}: ${reason}`, userId);
      }

      const claimed = await tx.borrowingMovement.updateMany({
        where: { id: movementId, status: BorrowingMovementStatus.POSTED },
        data: { status: BorrowingMovementStatus.REVERSED, reversedBy: userId, reversedAt: new Date(), reversalReason: reason },
      });
      if (claimed.count === 0) throw new ConflictException('This was just reversed by someone else');

      const after = await tx.borrowingMovement.findMany({ where: { borrowingId: id } });
      const { outstanding } = outstandingOf(after);
      const status =
        movement.kind === BorrowingMovementKind.START ? BorrowingStatus.CANCELLED : outstanding.gt(0) ? BorrowingStatus.OPEN : BorrowingStatus.SETTLED;
      if (status !== borrowing.status) await tx.borrowing.update({ where: { id }, data: { status } });

      await this.audit.recordInTx(tx, {
        entityType: 'BORROWING',
        entityId: id,
        action: movement.kind === BorrowingMovementKind.START ? 'BORROWING_CANCELLED' : 'BORROWING_REPAYMENT_REVERSED',
        actorUserId: userId,
        reason,
        metadata: { movementId, amount: movement.amount.toFixed(2), ledgerEntryId: movement.ledgerEntryId },
      });

      return this.shape(await tx.borrowing.findUniqueOrThrow({ where: { id }, include }));
    });
  }

  async update(id: string, dto: UpdateBorrowingDto, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const borrowing = await tx.borrowing.findUnique({ where: { id } });
      if (!borrowing) throw new NotFoundException('Record not found');
      if (borrowing.status === BorrowingStatus.CANCELLED) throw new ConflictException('A cancelled record cannot be changed');
      const data: Prisma.BorrowingUpdateInput = {};
      if (dto.expectedReturnDate !== undefined) {
        const expected = dto.expectedReturnDate === null ? null : day(dto.expectedReturnDate);
        if (expected && expected < borrowing.startDate) throw new BadRequestException('The expected return date is before the start date');
        data.expectedReturnDate = expected;
      }
      if (dto.partyContact !== undefined) data.partyContact = dto.partyContact.trim() || null;
      if (dto.notes !== undefined) data.notes = dto.notes.trim() || null;
      if (Object.keys(data).length === 0) throw new BadRequestException('Nothing to change');

      await tx.borrowing.update({ where: { id }, data });
      await this.audit.recordInTx(tx, {
        entityType: 'BORROWING',
        entityId: id,
        action: 'BORROWING_DETAILS_UPDATED',
        actorUserId: userId,
        oldValue: { expectedReturnDate: borrowing.expectedReturnDate, partyContact: borrowing.partyContact, notes: borrowing.notes },
        newValue: { expectedReturnDate: data.expectedReturnDate, partyContact: data.partyContact, notes: data.notes },
      });
      return this.shape(await tx.borrowing.findUniqueOrThrow({ where: { id }, include }));
    });
  }

  async list(query: ListBorrowingsQueryDto) {
    const search = query.search?.trim();
    const rows = await this.prisma.borrowing.findMany({
      where: {
        ...(query.direction ? { direction: query.direction } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(search ? { partyName: { contains: search, mode: 'insensitive' } } : {}),
      },
      include,
      orderBy: [{ status: 'asc' }, { startDate: 'desc' }],
      take: 300,
    });
    const today = startOfDay(new Date());
    return rows.map((r) => this.shape(r, today));
  }

  async get(id: string) {
    const row = await this.prisma.borrowing.findUnique({ where: { id }, include });
    if (!row) throw new NotFoundException('Record not found');
    return this.shape(row);
  }

  /** What the company owes and is owed right now, per currency, with overdue amounts. */
  async summary() {
    const open = await this.prisma.borrowing.findMany({ where: { status: BorrowingStatus.OPEN }, include });
    const today = startOfDay(new Date());
    const side = () => ({ outstanding: {} as Money, overdue: {} as Money, openCount: 0, overdueCount: 0 });
    const result = { weOwe: side(), owedToUs: side() };
    const add = (m: Money, c: string, v: Prisma.Decimal) => {
      m[c] = new Prisma.Decimal(m[c] ?? 0).add(v).toFixed(2);
    };
    for (const b of open) {
      const s = this.shape(b, today);
      const target = b.direction === BorrowingDirection.BORROWED ? result.weOwe : result.owedToUs;
      const left = new Prisma.Decimal(s.outstanding);
      if (left.lte(0)) continue;
      target.openCount += 1;
      add(target.outstanding, b.currency, left);
      if (s.overdue) {
        target.overdueCount += 1;
        add(target.overdue, b.currency, left);
      }
    }
    return result;
  }
}
