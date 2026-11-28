import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BillSourceDepartment, BillType, InvoiceStatus, Prisma, VerificationStatus } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { paginate } from '../../../common/pagination/paginate.util';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RbacService } from '../../../common/rbac/rbac.service';

import { BillLineItemDto, CancelBillDto, CreateBillDto, ListBillsQueryDto, UpdateBillDto } from './dto/income.dto';
import { firstOfMonth, lockBill, paymentStatusOf, recomputeBill } from './income.util';

/** What a person may see and do with bills, worked out from permissions (never from role names). */
export interface BillAccess {
  userId: string;
  createDepartments: BillSourceDepartment[];
  readAll: boolean;
  readDepartments: BillSourceDepartment[];
  canUpdate: boolean;
  canCancel: boolean;
}

const DEPARTMENT_PERMISSIONS: Array<{ department: BillSourceDepartment; create: string; read: string }> = [
  { department: BillSourceDepartment.SALES, create: 'finance.bill.create.sales', read: 'finance.bill.read.sales' },
  { department: BillSourceDepartment.ACADEMICS, create: 'finance.bill.create.academics', read: 'finance.bill.read.academics' },
];

const BILL_INCLUDE = {
  lineItems: true,
  student: { select: { id: true, businessId: true, firstName: true, lastName: true, leadId: true } },
  creator: { select: { id: true, email: true } },
} satisfies Prisma.InvoiceInclude;

type BillRow = Prisma.InvoiceGetPayload<{ include: typeof BILL_INCLUDE }>;

@Injectable()
export class BillService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
    private readonly rbac: RbacService,
  ) {}

  async accessFor(userId: string): Promise<BillAccess> {
    const perms = await this.rbac.getPermissionsForUser(userId);
    return {
      userId,
      createDepartments: DEPARTMENT_PERMISSIONS.filter((d) => perms.has(d.create)).map((d) => d.department),
      readAll: perms.has('finance.bill.read.all'),
      readDepartments: DEPARTMENT_PERMISSIONS.filter((d) => perms.has(d.read)).map((d) => d.department),
      canUpdate: perms.has('finance.bill.update'),
      canCancel: perms.has('finance.bill.cancel'),
    };
  }

  canSee(bill: { createdBy: string; sourceDepartment: BillSourceDepartment | null }, a: BillAccess) {
    return (
      a.readAll ||
      bill.createdBy === a.userId ||
      (!!bill.sourceDepartment && a.readDepartments.includes(bill.sourceDepartment))
    );
  }

  private studentScope(a: BillAccess): Prisma.StudentWhereInput {
    return a.readAll || a.readDepartments.length > 0 ? {} : { lead: { assignedToUserId: a.userId } };
  }

  /** Student picker for the bill form: only students this person may bill. */
  async searchStudents(q: string, userId: string) {
    const access = await this.accessFor(userId);
    if (access.createDepartments.length === 0) throw new ForbiddenException('You cannot create bills');
    const text = q.trim();
    if (text.length < 2) return [];
    const students = await this.prisma.student.findMany({
      where: {
        ...this.studentScope(access),
        OR: [
          { firstName: { contains: text, mode: 'insensitive' } },
          { lastName: { contains: text, mode: 'insensitive' } },
          { businessId: { contains: text, mode: 'insensitive' } },
          { lead: { firstName: { contains: text, mode: 'insensitive' } } },
        ],
      },
      take: 10,
      orderBy: { firstName: 'asc' },
      select: { id: true, businessId: true, firstName: true, lastName: true, currentGrade: true, lead: { select: { firstName: true, lastName: true } } },
    });
    return students.map((s) => ({
      id: s.id,
      businessId: s.businessId,
      name: [s.firstName, s.lastName].filter(Boolean).join(' '),
      grade: s.currentGrade,
      parentName: [s.lead.firstName, s.lead.lastName].filter(Boolean).join(' ') || null,
    }));
  }

  // ── Create ──────────────────────────────────────────────────────────────────

  async create(dto: CreateBillDto, userId: string) {
    const access = await this.accessFor(userId);
    if (!access.createDepartments.includes(dto.department)) {
      throw new ForbiddenException('You cannot create bills for this department');
    }

    const billingMonth = dto.billingMonth ? firstOfMonth(dto.billingMonth) : null;
    if (dto.billType === BillType.RECURRING_TUITION) {
      if (!billingMonth) throw new BadRequestException('Recurring tuition needs a billing month');
      if (!dto.hoursPurchased) throw new BadRequestException('Recurring tuition needs the hours purchased');
    }
    const { subtotal, discount, total } = this.figures(dto.lineItems, dto.discountAmount);

    // Heads and Finance can bill any student; a counsellor only bills students of leads assigned to them.
    const student = await this.prisma.student.findFirst({ where: { id: dto.studentId, ...this.studentScope(access) } });
    if (!student) throw new NotFoundException('Student not found');

    if (dto.billType === BillType.RECURRING_TUITION && billingMonth) {
      const clash = await this.prisma.invoice.findFirst({
        where: {
          studentId: dto.studentId,
          billType: BillType.RECURRING_TUITION,
          billingMonth,
          productName: dto.productName.trim(),
          status: { not: InvoiceStatus.VOIDED },
        },
        select: { businessId: true },
      });
      if (clash) {
        throw new ConflictException(
          `${clash.businessId} already bills this student for that month. Edit it, or use a different product name for an extra service.`,
        );
      }
    }

    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const businessId = await this.idGenerator.nextIdInTx(tx, 'INV');
        const bill = await tx.invoice.create({
          data: {
            businessId,
            studentId: student.id,
            leadId: student.leadId,
            status: InvoiceStatus.ISSUED,
            subtotal,
            discountAmount: discount,
            total,
            amountPaid: new Prisma.Decimal(0),
            outstanding: total,
            currency: dto.currency,
            sourceDepartment: dto.department,
            billType: dto.billType,
            billingMonth,
            dueDate: new Date(dto.dueDate),
            hoursPurchased: dto.hoursPurchased ? new Prisma.Decimal(dto.hoursPurchased) : null,
            productName: dto.productName.trim(),
            createdBy: userId,
            issuedBy: userId,
            issuedAt: new Date(),
            lineItems: { create: this.lineItemRows(dto.lineItems) },
          },
        });
        await this.audit.recordInTx(tx, {
          entityType: 'BILL',
          entityId: bill.id,
          action: 'BILL_CREATED',
          actorUserId: userId,
          newValue: { businessId, department: dto.department, total: total.toFixed(2), currency: dto.currency, student: student.businessId },
        });
        return bill.id;
      });
      return await this.get(id, userId);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('A bill for this student, month and product already exists');
      }
      throw e;
    }
  }

  // ── Edit (same Bill ID, with history) ───────────────────────────────────────

  async update(id: string, dto: UpdateBillDto, userId: string) {
    const access = await this.accessFor(userId);
    if (!access.canUpdate) throw new ForbiddenException('You cannot edit bills');

    await this.prisma.$transaction(async (tx) => {
      await lockBill(tx, id);
      const bill = await tx.invoice.findUnique({ where: { id }, include: { lineItems: true } });
      if (!bill || !this.canSee(bill, access)) throw new NotFoundException('Bill not found');
      if (bill.status === InvoiceStatus.VOIDED) throw new BadRequestException('A cancelled bill cannot be edited');
      if (bill.createdBy !== userId && !(bill.sourceDepartment && access.readDepartments.includes(bill.sourceDepartment))) {
        throw new ForbiddenException('Only the person who created this bill, or the department head, can edit it');
      }

      const lineItems = dto.lineItems ?? bill.lineItems.map((l) => ({ type: l.type, description: l.description, quantity: l.quantity, unitAmount: l.unitAmount.toFixed(2) }));
      const discountText = dto.discountAmount ?? bill.discountAmount.toFixed(2);
      const { subtotal, discount, total } = this.figures(lineItems, discountText);
      if (total.lt(bill.amountPaid)) {
        throw new BadRequestException(
          `This bill already has ${bill.amountPaid.toFixed(2)} paid. It cannot be lowered below that; reverse a payment first.`,
        );
      }

      const billingMonth = dto.billingMonth ? firstOfMonth(dto.billingMonth) : bill.billingMonth;
      if (bill.billType === BillType.RECURRING_TUITION && billingMonth) {
        const clash = await tx.invoice.findFirst({
          where: {
            id: { not: id },
            studentId: bill.studentId,
            billType: BillType.RECURRING_TUITION,
            billingMonth,
            productName: (dto.productName ?? bill.productName ?? '').trim(),
            status: { not: InvoiceStatus.VOIDED },
          },
          select: { businessId: true },
        });
        if (clash) throw new ConflictException(`${clash.businessId} already bills this student for that month and product`);
      }

      if (dto.lineItems) {
        await tx.invoiceLineItem.deleteMany({ where: { invoiceId: id } });
        await tx.invoiceLineItem.createMany({ data: this.lineItemRows(dto.lineItems).map((r) => ({ ...r, invoiceId: id })) });
      }
      await tx.invoice.update({
        where: { id },
        data: {
          subtotal,
          discountAmount: discount,
          total,
          billingMonth,
          dueDate: dto.dueDate ? new Date(dto.dueDate) : bill.dueDate,
          productName: dto.productName?.trim() ?? bill.productName,
          hoursPurchased: dto.hoursPurchased ? new Prisma.Decimal(dto.hoursPurchased) : bill.hoursPurchased,
          revision: { increment: 1 },
        },
      });
      await recomputeBill(tx, id);
      await this.audit.recordInTx(tx, {
        entityType: 'BILL',
        entityId: id,
        action: 'BILL_EDITED',
        actorUserId: userId,
        reason: dto.reason,
        oldValue: { total: bill.total.toFixed(2), dueDate: bill.dueDate, revision: bill.revision },
        newValue: { total: total.toFixed(2), dueDate: dto.dueDate ?? bill.dueDate, revision: bill.revision + 1 },
      });
    });
    return this.get(id, userId);
  }

  // ── Cancel ──────────────────────────────────────────────────────────────────

  async cancel(id: string, dto: CancelBillDto, userId: string) {
    const access = await this.accessFor(userId);
    if (!access.canCancel) throw new ForbiddenException('You cannot cancel bills');

    await this.prisma.$transaction(async (tx) => {
      await lockBill(tx, id);
      const bill = await tx.invoice.findUnique({ where: { id } });
      if (!bill || !this.canSee(bill, access)) throw new NotFoundException('Bill not found');
      if (bill.status === InvoiceStatus.VOIDED) throw new ConflictException('This bill is already cancelled');
      if (bill.amountPaid.gt(0)) {
        throw new BadRequestException('This bill has verified payments. Reverse them before cancelling it.');
      }
      const pending = await tx.paymentSubmission.count({
        where: { invoiceId: id, verification: VerificationStatus.PENDING_VERIFICATION },
      });
      if (pending > 0) throw new BadRequestException('Payments are waiting to be verified for this bill. Finance needs to return or reject them first.');

      await tx.invoice.update({
        where: { id },
        data: { status: InvoiceStatus.VOIDED, voidedAt: new Date(), cancelReason: dto.reason, revision: { increment: 1 } },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'BILL',
        entityId: id,
        action: 'BILL_CANCELLED',
        actorUserId: userId,
        reason: dto.reason,
      });
    });
    return this.get(id, userId);
  }

  // ── Read ────────────────────────────────────────────────────────────────────

  async list(query: ListBillsQueryDto, userId: string) {
    const access = await this.accessFor(userId);
    const scope: Prisma.InvoiceWhereInput = access.readAll
      ? {}
      : { OR: [{ createdBy: userId }, ...(access.readDepartments.length ? [{ sourceDepartment: { in: access.readDepartments } }] : [])] };

    const and: Prisma.InvoiceWhereInput[] = [scope, { billType: { not: null } }];
    if (query.department) and.push({ sourceDepartment: query.department });
    if (query.billingMonth) and.push({ billingMonth: firstOfMonth(query.billingMonth) });
    if (query.search?.trim()) {
      const q = query.search.trim();
      and.push({
        OR: [
          { businessId: { contains: q, mode: 'insensitive' } },
          { student: { firstName: { contains: q, mode: 'insensitive' } } },
          { student: { lastName: { contains: q, mode: 'insensitive' } } },
          { student: { businessId: { contains: q, mode: 'insensitive' } } },
        ],
      });
    }
    const today = new Date();
    const todayStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    switch (query.paymentStatus) {
      case 'CANCELLED':
        and.push({ status: InvoiceStatus.VOIDED });
        break;
      case 'PAID':
        and.push({ status: InvoiceStatus.PAID });
        break;
      case 'OVERDUE':
        and.push({ status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] }, dueDate: { lt: todayStart } });
        break;
      case 'PARTIALLY_PAID':
        and.push({ status: InvoiceStatus.PARTIALLY_PAID, OR: [{ dueDate: null }, { dueDate: { gte: todayStart } }] });
        break;
      case 'UNPAID':
        and.push({ status: InvoiceStatus.ISSUED, OR: [{ dueDate: null }, { dueDate: { gte: todayStart } }] });
        break;
    }

    const page = await paginate(this.prisma.invoice as never, {
      where: { AND: and },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: BILL_INCLUDE,
      limit: query.limit,
      cursor: query.cursor,
    });
    return { ...page, data: (page.data as unknown as BillRow[]).map((b) => this.present(b)) };
  }

  async get(id: string, userId: string) {
    const access = await this.accessFor(userId);
    const bill = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        ...BILL_INCLUDE,
        collections: { orderBy: { createdAt: 'asc' }, include: { receipts: true, account: { select: { id: true, name: true } } } },
        paymentSubmissions: { orderBy: { submittedAt: 'desc' } },
      },
    });
    if (!bill || !this.canSee(bill, access)) throw new NotFoundException('Bill not found');
    const lead = bill.student.leadId
      ? await this.prisma.lead.findUnique({ where: { id: bill.student.leadId }, select: { firstName: true, lastName: true } })
      : null;
    return {
      ...this.present(bill),
      parentName: lead ? [lead.firstName, lead.lastName].filter(Boolean).join(' ') || null : null,
      collections: bill.collections,
      submissions: bill.paymentSubmissions.map((s) => ({ ...s, billChanged: s.billRevision !== bill.revision })),
    };
  }

  /** Bill with its calculated payment status and a readable student name. */
  private present(b: BillRow) {
    return {
      id: b.id,
      businessId: b.businessId,
      sourceDepartment: b.sourceDepartment,
      billType: b.billType,
      billingMonth: b.billingMonth,
      productName: b.productName,
      hoursPurchased: b.hoursPurchased,
      currency: b.currency,
      subtotal: b.subtotal,
      discountAmount: b.discountAmount,
      total: b.total,
      amountPaid: b.amountPaid,
      outstanding: b.outstanding,
      dueDate: b.dueDate,
      status: b.status,
      paymentStatus: paymentStatusOf(b),
      revision: b.revision,
      cancelReason: b.cancelReason,
      createdAt: b.createdAt,
      createdBy: b.createdBy,
      student: { id: b.student.id, businessId: b.student.businessId, name: [b.student.firstName, b.student.lastName].filter(Boolean).join(' ') },
      lineItems: b.lineItems,
    };
  }

  // ── Money maths ─────────────────────────────────────────────────────────────

  private figures(items: Array<Pick<BillLineItemDto, 'quantity' | 'unitAmount'>>, discountText?: string) {
    let subtotal = new Prisma.Decimal(0);
    for (const item of items) subtotal = subtotal.add(new Prisma.Decimal(item.unitAmount).mul(item.quantity));
    const discount = new Prisma.Decimal(discountText ?? 0);
    if (discount.gt(subtotal)) throw new BadRequestException('The discount cannot be more than the fee');
    const total = subtotal.sub(discount);
    if (total.lte(0)) throw new BadRequestException('The bill total must be greater than zero');
    return { subtotal, discount, total };
  }

  private lineItemRows(items: BillLineItemDto[]) {
    return items.map((i) => {
      const unitAmount = new Prisma.Decimal(i.unitAmount);
      return { type: i.type, description: i.description.trim(), quantity: i.quantity, unitAmount, totalAmount: unitAmount.mul(i.quantity) };
    });
  }
}
