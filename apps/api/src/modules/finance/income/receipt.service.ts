import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { paginate } from '../../../common/pagination/paginate.util';
import { PrismaService } from '../../../common/prisma/prisma.service';

import { BillService } from './bill.service';
import { ListReceiptsQueryDto } from './dto/income.dto';
import { firstOfMonth } from './income.util';

const RECEIPT_INCLUDE = {
  collection: {
    include: {
      account: { select: { id: true, name: true, type: true } },
      submission: {
        select: {
          id: true,
          businessId: true,
          paymentDate: true,
          paymentMethod: true,
          receivedInto: true,
          transactionReference: true,
          submittedBy: true,
          verifiedAt: true,
          verifiedBy: true,
        },
      },
      invoice: {
        select: {
          id: true,
          businessId: true,
          productName: true,
          billingMonth: true,
          sourceDepartment: true,
          billType: true,
          currency: true,
          total: true,
          amountPaid: true,
          outstanding: true,
          createdBy: true,
          student: { select: { id: true, businessId: true, firstName: true, lastName: true, lead: { select: { firstName: true, lastName: true } } } },
        },
      },
    },
  },
} satisfies Prisma.ReceiptInclude;

type ReceiptRow = Prisma.ReceiptGetPayload<{ include: typeof RECEIPT_INCLUDE }>;

const fullName = (p: { firstName: string | null; lastName: string | null } | null) => (p ? [p.firstName, p.lastName].filter(Boolean).join(' ') || null : null);

/**
 * Receipts for verified payments on bills. A receipt is only ever created when Finance verifies a
 * payment, and becomes void if that payment is reversed. Who may see a receipt follows the bill.
 */
@Injectable()
export class ReceiptService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bills: BillService,
  ) {}

  async list(query: ListReceiptsQueryDto, userId: string) {
    const access = await this.bills.accessFor(userId);
    const invoice: Prisma.InvoiceWhereInput[] = [this.bills.scopeOf(access), { billType: { not: null } }];
    if (query.department) invoice.push({ sourceDepartment: query.department });
    if (query.billingMonth) invoice.push({ billingMonth: firstOfMonth(query.billingMonth) });

    const and: Prisma.ReceiptWhereInput[] = [{ collection: { invoice: { AND: invoice } } }];
    if (query.status) and.push({ isValid: query.status === 'GENERATED' });
    if (query.from || query.to) {
      if (query.from && query.to && query.from > query.to) throw new BadRequestException('The start date is after the end date');
      const end = query.to ? new Date(`${query.to}T00:00:00`) : null;
      end?.setDate(end.getDate() + 1);
      and.push({ generatedAt: { ...(query.from ? { gte: new Date(`${query.from}T00:00:00`) } : {}), ...(end ? { lt: end } : {}) } });
    }
    if (query.search?.trim()) {
      const q = query.search.trim();
      const text = { contains: q, mode: 'insensitive' as const };
      and.push({
        OR: [
          { businessId: text },
          { collection: { invoice: { businessId: text } } },
          { collection: { submission: { transactionReference: text } } },
          { collection: { invoice: { student: { firstName: text } } } },
          { collection: { invoice: { student: { lastName: text } } } },
          { collection: { invoice: { student: { lead: { firstName: text } } } } },
          { collection: { invoice: { student: { lead: { lastName: text } } } } },
        ],
      });
    }

    const page = await paginate(this.prisma.receipt as never, {
      where: { AND: and },
      orderBy: [{ generatedAt: 'desc' }, { id: 'desc' }],
      include: RECEIPT_INCLUDE,
      limit: query.limit ?? 25,
      cursor: query.cursor,
    });
    const rows = page.data as unknown as ReceiptRow[];
    const names = await this.bills.names(rows.map((r) => r.collection?.submission.verifiedBy ?? ''));
    return { ...page, data: rows.map((r) => this.present(r, names)) };
  }

  async get(id: string, userId: string) {
    const access = await this.bills.accessFor(userId);
    const receipt = await this.prisma.receipt.findUnique({ where: { id }, include: RECEIPT_INCLUDE });
    const bill = receipt?.collection?.invoice;
    if (!receipt || !bill) throw new NotFoundException('Receipt not found');
    const visible = await this.prisma.invoice.count({ where: { AND: [{ id: bill.id }, this.bills.scopeOf(access)] } });
    if (visible === 0) throw new NotFoundException('Receipt not found');
    const names = await this.bills.names([receipt.collection?.submission.verifiedBy ?? '', receipt.collection?.submission.submittedBy ?? '']);
    return this.present(receipt, names);
  }

  private present(r: ReceiptRow, names: Map<string, string>) {
    const c = r.collection!;
    const s = c.submission;
    const bill = c.invoice;
    return {
      id: r.id,
      businessId: r.businessId,
      amount: r.amount,
      currency: c.currency,
      generatedAt: r.generatedAt,
      status: r.isValid ? ('GENERATED' as const) : ('VOID' as const),
      collection: { id: c.id, businessId: c.businessId, collectedAt: c.collectedAt, status: c.status, account: c.account },
      payment: {
        submissionId: s.id,
        submissionBusinessId: s.businessId,
        paymentDate: s.paymentDate,
        method: s.paymentMethod,
        receivedInto: s.receivedInto,
        transactionReference: s.transactionReference,
        submittedByName: names.get(s.submittedBy) ?? null,
        verifiedAt: s.verifiedAt ?? c.createdAt,
        verifiedByName: s.verifiedBy ? names.get(s.verifiedBy) ?? 'Unknown user' : null,
      },
      bill: {
        id: bill.id,
        businessId: bill.businessId,
        productName: bill.productName,
        billingMonth: bill.billingMonth,
        billType: bill.billType,
        sourceDepartment: bill.sourceDepartment,
        total: bill.total,
        amountPaid: bill.amountPaid,
        outstanding: bill.outstanding,
      },
      student: { id: bill.student.id, businessId: bill.student.businessId, name: fullName(bill.student) ?? bill.student.businessId },
      parentName: fullName(bill.student.lead),
    };
  }
}

export type ReceiptView = Awaited<ReturnType<ReceiptService['get']>>;
