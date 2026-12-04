import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BillSourceDepartment, CollectionRefundStatus, CollectionStatus, ExpenseCategory, ExpenseDepartment, ExpenseSource, InvoiceLineItemType, Prisma } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';
import { ExpenseService } from '../expenses/expense.service';
import { expensePaymentStatus } from '../expenses/expense.util';
import { lockBill } from '../income/income.util';

import { DecideRefundDto, ListRefundsQueryDto, RequestRefundDto } from './dto/refunds.dto';

const include = {
  collection: {
    select: {
      id: true,
      businessId: true,
      amount: true,
      currency: true,
      status: true,
      collectedAt: true,
      invoice: { select: { id: true, businessId: true, sourceDepartment: true } },
      student: { select: { id: true, businessId: true, firstName: true, lastName: true } },
    },
  },
  expense: { select: { id: true, businessId: true, amount: true, amountPaid: true, cancelledAt: true } },
} satisfies Prisma.CollectionRefundInclude;

type RefundRow = Prisma.CollectionRefundGetPayload<{ include: typeof include }>;

const ACTIVE: CollectionRefundStatus[] = [CollectionRefundStatus.REQUESTED, CollectionRefundStatus.APPROVED];

/**
 * Refunds give back money from a verified collection. Asking and approving are separate people; approving
 * hands a verified expense to Expenses, so the money leaves through the same payment path as every other
 * payment (account, ledger entry, period lock). The refunded total for a collection can never pass what was collected.
 */
@Injectable()
export class RefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
    private readonly expenses: ExpenseService,
  ) {}

  private shape(r: RefundRow) {
    const s = r.collection.student;
    return {
      id: r.id,
      businessId: r.businessId,
      status: r.status,
      amount: r.amount.toFixed(2),
      currency: r.currency,
      reason: r.reason,
      requestedBy: r.requestedBy,
      requestedAt: r.requestedAt,
      decidedBy: r.decidedBy,
      decidedAt: r.decidedAt,
      decisionNote: r.decisionNote,
      collection: { id: r.collection.id, businessId: r.collection.businessId, amount: r.collection.amount.toFixed(2), collectedAt: r.collection.collectedAt, status: r.collection.status },
      bill: { id: r.collection.invoice.id, businessId: r.collection.invoice.businessId },
      student: { id: s.id, businessId: s.businessId, name: [s.firstName, s.lastName].filter(Boolean).join(' ') },
      expense: r.expense
        ? {
            id: r.expense.id,
            businessId: r.expense.businessId,
            paymentStatus: expensePaymentStatus(r.expense),
            amountPaid: r.expense.amountPaid.toFixed(2),
            remaining: Prisma.Decimal.max(r.expense.amount.sub(r.expense.amountPaid), 0).toFixed(2),
          }
        : null,
    };
  }

  /** How much of a collection is already spoken for by other live refunds. */
  private async committed(tx: PrismaTxClient, collectionId: string, exceptId?: string) {
    const agg = await tx.collectionRefund.aggregate({
      where: { collectionId, status: { in: ACTIVE }, ...(exceptId ? { id: { not: exceptId } } : {}) },
      _sum: { amount: true },
    });
    return agg._sum.amount ?? new Prisma.Decimal(0);
  }

  /**
   * Registration fees are never refundable. Across all payments of one bill, live refunds can
   * reach at most the bill total minus its registration fee lines.
   */
  private async assertBillLimit(tx: PrismaTxClient, invoiceId: string, amount: Prisma.Decimal, exceptId?: string) {
    const bill = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { lineItems: { select: { type: true, totalAmount: true } } } });
    const registration = bill.lineItems
      .filter((l) => l.type === InvoiceLineItemType.REGISTRATION_FEE)
      .reduce((sum, l) => sum.add(l.totalAmount), new Prisma.Decimal(0));
    const limit = Prisma.Decimal.max(bill.total.sub(registration), 0);
    const agg = await tx.collectionRefund.aggregate({
      where: { collection: { invoiceId }, status: { in: ACTIVE }, ...(exceptId ? { id: { not: exceptId } } : {}) },
      _sum: { amount: true },
    });
    const used = agg._sum.amount ?? new Prisma.Decimal(0);
    if (used.add(amount).gt(limit)) {
      const left = Prisma.Decimal.max(limit.sub(used), 0);
      throw new BadRequestException(
        registration.gt(0)
          ? `Registration fees are not refundable. Only ${left.toFixed(2)} ${bill.currency} of ${bill.businessId} can still be refunded.`
          : `Only ${left.toFixed(2)} ${bill.currency} of ${bill.businessId} can still be refunded.`,
      );
    }
  }

  async request(dto: RequestRefundDto, userId: string) {
    const amount = new Prisma.Decimal(dto.amount);
    if (amount.lte(0)) throw new BadRequestException('The refund amount must be more than zero');
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('Say why this is being refunded');

    return this.prisma.$transaction(async (tx) => {
      const found = await tx.collection.findUnique({ where: { id: dto.collectionId }, select: { invoiceId: true } });
      if (!found) throw new NotFoundException('Collection not found');
      // Lock the bill first, then the collection, so two refunds on one bill are checked one after the other.
      await lockBill(tx, found.invoiceId);
      await tx.$queryRaw`SELECT id FROM collections WHERE id = ${dto.collectionId} FOR UPDATE`;
      const collection = await tx.collection.findUniqueOrThrow({ where: { id: dto.collectionId } });
      if (collection.status !== CollectionStatus.POSTED) throw new BadRequestException('This collection was reversed, so there is nothing to refund');
      const available = collection.amount.sub(await this.committed(tx, collection.id));
      if (amount.gt(available)) {
        throw new BadRequestException(`Only ${available.toFixed(2)} ${collection.currency} of this collection can still be refunded`);
      }
      await this.assertBillLimit(tx, collection.invoiceId, amount);
      const businessId = await this.idGenerator.nextIdInTx(tx, 'RFD');
      const created = await tx.collectionRefund.create({
        data: { businessId, collectionId: collection.id, amount, currency: collection.currency, reason, requestedBy: userId },
        include,
      });
      await this.audit.recordInTx(tx, {
        entityType: 'COLLECTION_REFUND',
        entityId: created.id,
        action: 'REFUND_REQUESTED',
        actorUserId: userId,
        newValue: { businessId, collection: collection.businessId, amount: amount.toFixed(2), currency: collection.currency },
      });
      return this.shape(created);
    });
  }

  async decide(id: string, dto: DecideRefundDto, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const refund = await tx.collectionRefund.findUnique({ where: { id }, include: { collection: { include: { invoice: true, student: true } } } });
      if (!refund) throw new NotFoundException('Refund not found');
      if (refund.status !== CollectionRefundStatus.REQUESTED) throw new ConflictException('This refund was already decided');
      if (refund.requestedBy === userId) throw new ForbiddenException('Someone else has to decide a refund you asked for');

      if (!dto.approve) {
        const note = dto.note?.trim();
        if (!note) throw new BadRequestException('Say why it is being rejected');
        const claimed = await tx.collectionRefund.updateMany({
          where: { id, status: CollectionRefundStatus.REQUESTED },
          data: { status: CollectionRefundStatus.REJECTED, decidedBy: userId, decidedAt: new Date(), decisionNote: note },
        });
        if (claimed.count === 0) throw new ConflictException('This refund was just decided by someone else');
        await this.audit.recordInTx(tx, { entityType: 'COLLECTION_REFUND', entityId: id, action: 'REFUND_REJECTED', actorUserId: userId, newValue: { note } });
        return this.shape((await tx.collectionRefund.findUniqueOrThrow({ where: { id }, include })));
      }

      await lockBill(tx, refund.collection.invoiceId);
      await tx.$queryRaw`SELECT id FROM collections WHERE id = ${refund.collectionId} FOR UPDATE`;
      if (refund.collection.status !== CollectionStatus.POSTED) throw new BadRequestException('This collection was reversed, so it cannot be refunded');
      const others = await this.committed(tx, refund.collectionId, id);
      if (others.add(refund.amount).gt(refund.collection.amount)) throw new BadRequestException('Approving this would refund more than was collected');
      await this.assertBillLimit(tx, refund.collection.invoiceId, refund.amount, id);

      const dept = refund.collection.invoice.sourceDepartment;
      const department = dept === BillSourceDepartment.SALES ? ExpenseDepartment.SALES : dept === BillSourceDepartment.ACADEMICS ? ExpenseDepartment.ACADEMICS : ExpenseDepartment.ADMINISTRATION;
      const studentName = [refund.collection.student.firstName, refund.collection.student.lastName].filter(Boolean).join(' ');
      const today = new Date();
      // The request came from the requester; the approver verifies and approves, so no third person is needed.
      const expense = await this.expenses.receiveFromModule(
        {
          sourceModule: ExpenseSource.FINANCE,
          sourceReference: `REFUND-${id}`,
          expenseDate: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())),
          department,
          category: ExpenseCategory.REFUNDS,
          description: `Refund ${refund.businessId} for ${refund.collection.invoice.businessId}: ${refund.reason}`.slice(0, 500),
          payeeName: studentName,
          amount: refund.amount,
          currency: refund.currency,
          actorUserId: refund.requestedBy,
        },
        tx,
        { autoVerifiedBy: userId, autoApprovedBy: userId },
      );

      const claimed = await tx.collectionRefund.updateMany({
        where: { id, status: CollectionRefundStatus.REQUESTED },
        data: { status: CollectionRefundStatus.APPROVED, decidedBy: userId, decidedAt: new Date(), decisionNote: dto.note?.trim() || null, expenseId: expense.id },
      });
      if (claimed.count === 0) throw new ConflictException('This refund was just decided by someone else');
      await this.audit.recordInTx(tx, {
        entityType: 'COLLECTION_REFUND',
        entityId: id,
        action: 'REFUND_APPROVED',
        actorUserId: userId,
        newValue: { expense: expense.businessId, amount: refund.amount.toFixed(2) },
      });
      return this.shape(await tx.collectionRefund.findUniqueOrThrow({ where: { id }, include }));
    });
  }

  /** The person who asked can withdraw a request that has not been decided. */
  async cancel(id: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const refund = await tx.collectionRefund.findUnique({ where: { id } });
      if (!refund) throw new NotFoundException('Refund not found');
      if (refund.requestedBy !== userId) throw new ForbiddenException('Only the person who asked can withdraw this');
      const claimed = await tx.collectionRefund.updateMany({
        where: { id, status: CollectionRefundStatus.REQUESTED },
        data: { status: CollectionRefundStatus.CANCELLED, decidedBy: userId, decidedAt: new Date(), decisionNote: 'Withdrawn by the requester' },
      });
      if (claimed.count === 0) throw new ConflictException('This refund was already decided');
      await this.audit.recordInTx(tx, { entityType: 'COLLECTION_REFUND', entityId: id, action: 'REFUND_CANCELLED', actorUserId: userId });
      return this.shape(await tx.collectionRefund.findUniqueOrThrow({ where: { id }, include }));
    });
  }

  async list(query: ListRefundsQueryDto) {
    const rows = await this.prisma.collectionRefund.findMany({
      where: {
        ...(query.status ? { status: query.status as CollectionRefundStatus } : {}),
        ...(query.collectionId ? { collectionId: query.collectionId } : {}),
        ...(query.invoiceId ? { collection: { invoiceId: query.invoiceId } } : {}),
      },
      include,
      orderBy: { requestedAt: 'desc' },
      take: 200,
    });
    return rows.map((r) => this.shape(r));
  }

  async get(id: string) {
    const row = await this.prisma.collectionRefund.findUnique({ where: { id }, include });
    if (!row) throw new NotFoundException('Refund not found');
    return this.shape(row);
  }
}
