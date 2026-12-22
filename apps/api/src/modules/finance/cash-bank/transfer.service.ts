import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Currency, FinanceAccountStatus, LedgerDirection, LedgerSourceModule, Prisma, TransferStatus } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { paginate } from '../../../common/pagination/paginate.util';
import { PrismaService } from '../../../common/prisma/prisma.service';

import { CreateTransferDto, ListTransfersQueryDto } from './dto/cash-bank.dto';
import { ExchangeRateService } from './exchange-rate.service';
import { LedgerService } from './ledger.service';

/**
 * Defaults per currency, chosen to be roughly the same real value (about AED 50,000),
 * because one raw number would mean very different amounts in AED and INR.
 */
const DEFAULT_APPROVAL_LIMITS: Record<Currency, number> = { AED: 50_000, INR: 1_000_000 };

/**
 * Transfers at or above this amount (in the source account's currency) need approval.
 * Override per currency with FINANCE_TRANSFER_APPROVAL_LIMIT_AED / FINANCE_TRANSFER_APPROVAL_LIMIT_INR.
 */
export function transferApprovalLimit(currency: Currency): Prisma.Decimal {
  const raw = process.env[`FINANCE_TRANSFER_APPROVAL_LIMIT_${currency}`];
  const parsed = raw ? Number(raw) : NaN;
  return new Prisma.Decimal(Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_APPROVAL_LIMITS[currency]);
}

/** Cross-currency: received must be within this fraction of sent x rate. Fees go in chargesAmount. */
const RATE_TOLERANCE = new Prisma.Decimal('0.01');

/**
 * Internal transfers between two accounts. A transfer is never income or expense.
 * It stays PENDING_CONFIRMATION until both ledger movements are posted together.
 */
@Injectable()
export class TransferService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly rates: ExchangeRateService,
  ) {}

  async create(dto: CreateTransferDto, actorUserId: string) {
    if (dto.sourceAccountId === dto.destinationAccountId) {
      throw new BadRequestException('Source and destination accounts must be different');
    }
    const [source, destination] = await Promise.all([
      this.prisma.financeAccount.findUnique({ where: { id: dto.sourceAccountId } }),
      this.prisma.financeAccount.findUnique({ where: { id: dto.destinationAccountId } }),
    ]);
    if (!source || !destination) throw new NotFoundException('Source or destination account not found');
    if (source.status !== FinanceAccountStatus.ACTIVE || destination.status !== FinanceAccountStatus.ACTIVE) {
      throw new BadRequestException('Both accounts must be active');
    }

    const amountSent = new Prisma.Decimal(dto.amountSent);
    const amountReceived = new Prisma.Decimal(dto.amountReceived);
    const charges = new Prisma.Decimal(dto.chargesAmount ?? 0);
    if (amountSent.lte(0) || amountReceived.lte(0)) throw new BadRequestException('Amounts must be greater than zero');

    let exchangeRate: Prisma.Decimal | null = null;
    if (source.currency === destination.currency) {
      if (!amountSent.equals(amountReceived)) {
        throw new BadRequestException(
          'Amount received must equal amount sent for same-currency transfers; record bank charges separately',
        );
      }
      if (dto.exchangeRate) throw new BadRequestException('Exchange rate applies only to cross-currency transfers');
    } else {
      if (!dto.exchangeRate) throw new BadRequestException('Exchange rate is required for cross-currency transfers');
      exchangeRate = new Prisma.Decimal(dto.exchangeRate);
      if (exchangeRate.lte(0)) throw new BadRequestException('Exchange rate must be greater than zero');
      // The amounts must agree with the rate, otherwise the gap is an unexplained gain or loss.
      const expected = amountSent.mul(exchangeRate);
      if (amountReceived.sub(expected).abs().div(expected).gt(RATE_TOLERANCE)) {
        throw new BadRequestException(
          `Amount received (${amountReceived.toFixed(2)}) does not match amount sent x rate (about ${expected.toFixed(2)}). ` +
            'Enter the rate you actually got; record bank fees in the charges field.',
        );
      }
    }

    // Realised exchange gain or loss: what arrived, against what the recorded rate for that day says should
    // have arrived. Fees are already separate (charges). Kept out of income and expenses (client document Module 9).
    let referenceRate: Prisma.Decimal | null = null;
    let referenceRateDate: Date | null = null;
    let exchangeDifference: Prisma.Decimal | null = null;
    if (exchangeRate) {
      const ref = await this.rates.resolve(source.currency, destination.currency, new Date(dto.transferDate));
      if (ref) {
        referenceRate = ref.rate;
        referenceRateDate = ref.rateDate;
        exchangeDifference = amountReceived.sub(amountSent.mul(ref.rate)).toDecimalPlaces(2);
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const businessId = await this.idGenerator.nextIdInTx(tx, 'TRF');
      const transfer = await tx.fundTransfer.create({
        data: {
          businessId,
          sourceAccountId: source.id,
          destinationAccountId: destination.id,
          amountSent,
          amountReceived,
          exchangeRate,
          referenceRate,
          referenceRateDate,
          exchangeDifference,
          chargesAmount: charges,
          reference: dto.reference,
          transferDate: new Date(dto.transferDate),
          createdBy: actorUserId,
        },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'FUND_TRANSFER',
        entityId: transfer.id,
        action: 'TRANSFER_CREATED',
        actorUserId,
        newValue: {
          businessId,
          from: source.businessId,
          to: destination.businessId,
          amountSent: amountSent.toFixed(2),
          amountReceived: amountReceived.toFixed(2),
        },
      });
      return { ...transfer, requiresApproval: amountSent.gte(transferApprovalLimit(source.currency)) };
    });
  }

  /** Approver must be a different person from the creator (maker-checker). */
  async approve(id: string, actorUserId: string) {
    const transfer = await this.getOrThrow(id);
    if (transfer.status !== TransferStatus.PENDING_CONFIRMATION) {
      throw new ConflictException('Only pending transfers can be approved');
    }
    if (transfer.createdBy === actorUserId) {
      throw new ForbiddenException('A transfer cannot be approved by the person who created it');
    }
    if (transfer.approvedBy) throw new ConflictException('Transfer is already approved');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.fundTransfer.update({ where: { id }, data: { approvedBy: actorUserId } });
      await this.audit.recordInTx(tx, {
        entityType: 'FUND_TRANSFER',
        entityId: id,
        action: 'TRANSFER_APPROVED',
        actorUserId,
      });
      return updated;
    });
  }

  /** Posts both sides of the transfer (plus any bank charge) atomically and marks it Completed. */
  async confirm(id: string, actorUserId: string) {
    const transfer = await this.getOrThrow(id);
    if (transfer.status !== TransferStatus.PENDING_CONFIRMATION) {
      throw new ConflictException('Only pending transfers can be confirmed');
    }
    const sourceCurrency = (
      await this.prisma.financeAccount.findUniqueOrThrow({ where: { id: transfer.sourceAccountId }, select: { currency: true } })
    ).currency;
    if (transfer.amountSent.gte(transferApprovalLimit(sourceCurrency)) && !transfer.approvedBy) {
      throw new ForbiddenException('This transfer needs approval before it can be confirmed');
    }

    return this.prisma.$transaction(async (tx) => {
      // Claim the transfer so a double click or retry cannot post the entries twice.
      const claimed = await tx.fundTransfer.updateMany({
        where: { id, status: TransferStatus.PENDING_CONFIRMATION },
        data: { status: TransferStatus.COMPLETED, completedAt: new Date() },
      });
      if (claimed.count === 0) throw new ConflictException('Transfer was already confirmed or cancelled');

      // If a reconciled period closed after the transfer was prepared, both sides post on the
      // first open day (the same day for both accounts) instead of failing and getting stuck.
      const entryDate = await this.ledger.firstOpenDate(
        tx,
        [transfer.sourceAccountId, transfer.destinationAccountId],
        transfer.transferDate,
      );
      const base = {
        sourceModule: LedgerSourceModule.TRANSFER,
        sourceRecordType: 'FUND_TRANSFER',
        sourceRecordId: id,
        transferId: id,
        entryDate,
        bankReference: transfer.reference ?? undefined,
        actorUserId,
      };
      await this.ledger.postInTx(tx, {
        ...base,
        accountId: transfer.sourceAccountId,
        direction: LedgerDirection.MONEY_OUT,
        amount: transfer.amountSent,
        description: `Transfer ${transfer.businessId} sent`,
        category: 'TRANSFER',
        idempotencyKey: `transfer:${id}:out`,
      });
      await this.ledger.postInTx(tx, {
        ...base,
        accountId: transfer.destinationAccountId,
        direction: LedgerDirection.MONEY_IN,
        amount: transfer.amountReceived,
        description: `Transfer ${transfer.businessId} received`,
        category: 'TRANSFER',
        idempotencyKey: `transfer:${id}:in`,
      });
      if (transfer.chargesAmount.gt(0)) {
        await this.ledger.postInTx(tx, {
          ...base,
          accountId: transfer.sourceAccountId,
          direction: LedgerDirection.MONEY_OUT,
          amount: transfer.chargesAmount,
          description: `Transfer ${transfer.businessId} bank charges`,
          category: 'BANK_CHARGE',
          idempotencyKey: `transfer:${id}:fee`,
        });
      }

      await this.audit.recordInTx(tx, {
        entityType: 'FUND_TRANSFER',
        entityId: id,
        action: 'TRANSFER_COMPLETED',
        actorUserId,
      });
      return tx.fundTransfer.findUniqueOrThrow({ where: { id } });
    });
  }

  async cancel(id: string, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.fundTransfer.updateMany({
        where: { id, status: TransferStatus.PENDING_CONFIRMATION },
        data: { status: TransferStatus.CANCELLED },
      });
      if (claimed.count === 0) throw new ConflictException('Only pending transfers can be cancelled');
      await this.audit.recordInTx(tx, {
        entityType: 'FUND_TRANSFER',
        entityId: id,
        action: 'TRANSFER_CANCELLED',
        actorUserId,
      });
      return tx.fundTransfer.findUniqueOrThrow({ where: { id } });
    });
  }

  list(query: ListTransfersQueryDto) {
    const search = query.search?.trim();
    const where: Prisma.FundTransferWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      // Either side of the transfer
      ...(query.accountId ? { OR: [{ sourceAccountId: query.accountId }, { destinationAccountId: query.accountId }] } : {}),
      ...(query.from || query.to
        ? { transferDate: { ...(query.from ? { gte: new Date(query.from) } : {}), ...(query.to ? { lte: new Date(query.to) } : {}) } }
        : {}),
      ...(search
        ? { AND: [{ OR: [{ businessId: { contains: search, mode: 'insensitive' } }, { reference: { contains: search, mode: 'insensitive' } }] }] }
        : {}),
    };
    return paginate(this.prisma.fundTransfer as never, {
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { source: { select: { name: true, currency: true } }, destination: { select: { name: true, currency: true } } },
      limit: query.limit,
      cursor: query.cursor,
    });
  }

  private async getOrThrow(id: string) {
    const transfer = await this.prisma.fundTransfer.findUnique({ where: { id } });
    if (!transfer) throw new NotFoundException('Transfer not found');
    return transfer;
  }
}
