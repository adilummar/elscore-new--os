import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BillSourceDepartment, BillType, CollectionNoteType, ContactOutcome, Currency, InvoiceStatus, Prisma, UnbilledStatus, VerificationStatus } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { paginate } from '../../../common/pagination/paginate.util';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';
import { CLEARED_BY_HEAD } from '../../../common/quotation-check';
import { RbacService } from '../../../common/rbac/rbac.service';
import { businessToday } from '../business-day';
import { assertNotSameBill, lockStudent } from '../duplicate.util';

import { BillLineItemDto, CancelBillDto, CreateBillDto, ListBillsQueryDto, NextPaymentDto, UpdateBillDto } from './dto/income.dto';
import { firstOfMonth, lockBill, paymentStatusOf, recomputeBill } from './income.util';
import { releaseQuotation } from './quotation-flow.util';
import { quotationPrice } from '../../mentoring/student-payment';

/** Sales collects the registration fee once, with the first payment. Bills from the Mentoring team (Academics)
 *  never carry it (owner decision 2026-12-14). */
export const ACADEMICS_REGISTRATION_FEE_MESSAGE =
  'Bills from the Mentoring team (Academics) cannot include a registration fee. Sales collects it once with the first payment.';

/** Once a payment on a bill is verified, the parent holds a receipt for it, so what the bill charges is locked.
 *  Only the due date and notes can change. To change the amounts, Finance reverses the payment first;
 *  extra classes go on a new bill (owner decision 2026-12-18). */
export const PAID_BILL_LOCKED_MESSAGE =
  'This bill has a verified payment, so its fees, discount, hours, month and product are locked. Only the due date and notes can change. To change the amounts, Finance has to reverse the payment first. For extra classes, make a new bill.';

export function assertNoRegistrationFeeFromAcademics(department: BillSourceDepartment | null | undefined, lines: Array<{ type: string }>) {
  if (department === BillSourceDepartment.ACADEMICS && lines.some((l) => l.type === 'REGISTRATION_FEE')) {
    throw new BadRequestException(ACADEMICS_REGISTRATION_FEE_MESSAGE);
  }
}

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
  quotation: { select: { id: true, quotationNumber: true, quotationNotes: true, offerReason: true } },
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

  /**
   * Whoever collects a quotation's bill now can open it, even when someone before them made it: the lead's
   * counsellor for the first sale, the student's Mentor after that.
   */
  private collects(a: BillAccess): Prisma.InvoiceWhereInput {
    return {
      quotationId: { not: null },
      OR: [
        { sourceDepartment: BillSourceDepartment.SALES, student: { lead: { assignedToUserId: a.userId } } },
        { sourceDepartment: BillSourceDepartment.ACADEMICS, student: { mentoringActivation: { currentMentorUserId: a.userId, status: { not: 'CANCELLED' } } } },
      ],
    };
  }

  async canOpen(bill: { id: string; createdBy: string; sourceDepartment: BillSourceDepartment | null }, a: BillAccess): Promise<boolean> {
    return this.canSee(bill, a) || (await this.prisma.invoice.count({ where: { id: bill.id, ...this.collects(a) } })) > 0;
  }

  /** Whoever collects the bill now, their head, or Finance. A former owner of the lead may look, not act. */
  private async mayCollect(bill: { id: string; sourceDepartment: BillSourceDepartment | null }, a: BillAccess): Promise<boolean> {
    if (a.readAll || (bill.sourceDepartment && a.readDepartments.includes(bill.sourceDepartment))) return true;
    return (await this.prisma.invoice.count({ where: { id: bill.id, ...this.collects(a) } })) > 0;
  }

  /** The parent paid part of a quotation: the day the rest comes, or the day to call again. Reminders follow this day. */
  async setNextPayment(id: string, dto: NextPaymentDto, userId: string) {
    const access = await this.accessFor(userId);
    const found = await this.prisma.invoice.findUnique({ where: { id }, select: { id: true, createdBy: true, sourceDepartment: true, quotationId: true } });
    if (!found?.quotationId || !(await this.canOpen(found, access))) throw new NotFoundException('Bill not found');
    if (!(await this.mayCollect(found, access))) throw new ForbiddenException('Someone else collects this payment now.');

    await this.prisma.$transaction(async (tx) => {
      await lockBill(tx, id);
      const bill = await tx.invoice.findUniqueOrThrow({ where: { id }, select: { status: true, outstanding: true } });
      if (bill.status === InvoiceStatus.VOIDED) throw new BadRequestException('This bill is cancelled.');
      if (bill.outstanding.lte(0)) throw new BadRequestException('Nothing is left to collect.');
      await this.saveNextPayment(tx, id, dto, userId);
    });
    return { ok: true };
  }

  /** Call with the bill locked. Not a correction of the bill: what it charges stays the same. */
  async saveNextPayment(tx: PrismaTxClient, id: string, dto: NextPaymentDto, userId: string) {
    const date = new Date(`${dto.date}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('Choose the date.');
    if (date < businessToday()) throw new BadRequestException('The date cannot be in the past.');
    const pays = dto.outcome === 'PROMISED_TO_PAY';
    const { dueDate } = await tx.invoice.findUniqueOrThrow({ where: { id }, select: { dueDate: true } });
    if (pays) await tx.invoice.update({ where: { id }, data: { dueDate: date } });
    await tx.collectionFollowUp.create({
      data: { invoiceId: id, type: CollectionNoteType.CONTACT, outcome: dto.outcome, notes: dto.notes?.trim() || null, nextFollowUpDate: date, createdBy: userId },
    });
    const moved = pays && day(dueDate) !== dto.date;
    await this.audit.recordInTx(tx, {
      entityType: 'BILL',
      entityId: id,
      action: 'COLLECTION_CONTACT_RECORDED',
      actorUserId: userId,
      oldValue: moved ? { dueDate: day(dueDate) } : undefined,
      newValue: { outcome: dto.outcome, next: dto.date, ...(moved ? { dueDate: dto.date, changed: ['dueDate'] } : {}) },
    });
  }

  /** Heads and Finance bill any student; a counsellor bills students of their own leads, and a Mentor the
   *  students assigned to them (owner decision 2026-12-15). */
  private studentScope(a: BillAccess): Prisma.StudentWhereInput {
    if (a.readAll || a.readDepartments.length > 0) return {};
    return {
      OR: [
        { lead: { assignedToUserId: a.userId } },
        { mentoringActivation: { currentMentorUserId: a.userId, status: { not: 'CANCELLED' } } },
      ],
    };
  }

  /** One student for the bill form, if this person may bill them (used when the form opens from a student). */
  async billableStudent(id: string, userId: string) {
    const access = await this.accessFor(userId);
    if (access.createDepartments.length === 0) throw new ForbiddenException('You cannot create bills');
    const s = await this.prisma.student.findFirst({
      where: { id, ...this.studentScope(access) },
      select: { id: true, businessId: true, firstName: true, lastName: true, currentGrade: true, lead: { select: { firstName: true, lastName: true } } },
    });
    if (!s) throw new NotFoundException('Student not found');
    return {
      id: s.id,
      businessId: s.businessId,
      name: [s.firstName, s.lastName].filter(Boolean).join(' '),
      grade: s.currentGrade,
      parentName: [s.lead.firstName, s.lead.lastName].filter(Boolean).join(' ') || null,
    };
  }

  /**
   * The monthly price for a student per the latest quotation Finance accepted (offers included, no registration
   * fee), so the Mentoring team bills from it from the second payment on. Students with no accepted quotation
   * fall back to their latest generated one.
   */
  async quotationPriceFor(studentId: string, userId: string) {
    const access = await this.accessFor(userId);
    if (access.createDepartments.length === 0) throw new ForbiddenException('You cannot create bills');
    const student = await this.prisma.student.findFirst({ where: { id: studentId, ...this.studentScope(access) }, select: { id: true } });
    if (!student) throw new NotFoundException('Student not found');
    const include = { lineItems: true } as const;
    const quotation =
      (await this.prisma.quotation.findFirst({ where: { studentId, status: 'GENERATED', financeAcceptedAt: { not: null } }, orderBy: { financeAcceptedAt: 'desc' }, include })) ??
      (await this.prisma.quotation.findFirst({ where: { studentId, status: 'GENERATED', ...CLEARED_BY_HEAD }, orderBy: { createdAt: 'desc' }, include }));
    return quotationPrice(quotation);
  }

  /** Amounts recorded in Receivables for a student that no bill covers yet, so the bill form can ask about them. */
  async openUnbilled(studentId: string, userId: string) {
    await this.billableStudent(studentId, userId);
    const rows = await this.prisma.unbilledOutstanding.findMany({
      where: { studentId, status: UnbilledStatus.OPEN },
      orderBy: { createdAt: 'asc' },
      select: { id: true, businessId: true, amount: true, currency: true, reason: true },
    });
    return rows.map((r) => ({ ...r, amount: r.amount.toFixed(2) }));
  }

  /** Student picker for the bill form: only students this person may bill. */
  async searchStudents(q: string, userId: string) {
    const access = await this.accessFor(userId);
    if (access.createDepartments.length === 0) throw new ForbiddenException('You cannot create bills');
    const text = q.trim();
    if (text.length < 2) return [];
    const students = await this.prisma.student.findMany({
      where: {
        // Both rules carry their own OR, so they go side by side in AND: spreading them would let the
        // name search overwrite the scope and show every student.
        AND: [
          this.studentScope(access),
          {
            OR: [
              { firstName: { contains: text, mode: 'insensitive' } },
              { lastName: { contains: text, mode: 'insensitive' } },
              { businessId: { contains: text, mode: 'insensitive' } },
              { lead: { firstName: { contains: text, mode: 'insensitive' } } },
            ],
          },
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
    if (dto.billType === BillType.ADDITIONAL_HOURS && !dto.hoursPurchased) {
      throw new BadRequestException('An extra-hours bill needs the number of hours it covers');
    }
    assertNoRegistrationFeeFromAcademics(dto.department, dto.lineItems);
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
      const hours = dto.hoursPurchased ? new Prisma.Decimal(dto.hoursPurchased) : null;
      const id = await this.prisma.$transaction(async (tx) => {
        await lockStudent(tx, student.id);
        if (dto.department === BillSourceDepartment.SALES && dto.billType === BillType.NEW_SALE && !access.readDepartments.includes(BillSourceDepartment.SALES) && !access.readAll) {
          await this.assertHeadCleared(tx, student.id);
        }
        await assertNotSameBill(tx, { studentId: student.id, billType: dto.billType, billingMonth, total, hours, confirmed: dto.confirmDuplicate });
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
            hoursPurchased: hours,
            productName: dto.productName.trim(),
            notes: dto.notes?.trim() || null,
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
          newValue: { businessId, department: dto.department, total: total.toFixed(2), currency: dto.currency, student: student.businessId, ...(dto.confirmDuplicate ? { confirmedNotDuplicate: true } : {}) },
        });
        if (dto.coversUnbilledIds?.length) await this.coverUnbilled(tx, bill, dto.coversUnbilledIds, userId);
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

  /** A bill typed by hand must not go around the Sales Head's check of the quotation (owner decision 2026-12-29). */
  private async assertHeadCleared(tx: Prisma.TransactionClient, studentId: string) {
    const waiting = await tx.quotation.findFirst({ where: { studentId, headCheck: { in: ['PENDING', 'REJECTED'] } }, orderBy: { createdAt: 'desc' }, select: { quotationNumber: true, createdAt: true } });
    // A Mentor's newer quotation at the agreed rate needs no check, so it replaces the one that waits.
    if (!waiting || (await tx.quotation.count({ where: { studentId, OR: [{ headCheck: 'APPROVED' }, { headCheck: null, createdAt: { gt: waiting.createdAt } }] } })) > 0) return;
    throw new ConflictException(`The Sales Head has not verified ${waiting.quotationNumber}. Wait for that, then press Parent paid on it.`);
  }

  /** The bill now charges these amounts, so they leave Receivables and the money is counted once. */
  private async coverUnbilled(tx: Prisma.TransactionClient, bill: { id: string; businessId: string; studentId: string; currency: Currency; total: Prisma.Decimal }, ids: string[], userId: string) {
    const where = { id: { in: ids }, studentId: bill.studentId, currency: bill.currency, status: UnbilledStatus.OPEN };
    const rows = await tx.unbilledOutstanding.findMany({ where });
    const claimed = await tx.unbilledOutstanding.updateMany({
      where,
      data: { status: UnbilledStatus.BILLED, closedAt: new Date(), closeReason: `Billed in ${bill.businessId}`, billedInvoiceId: bill.id },
    });
    if (rows.length !== ids.length || claimed.count !== ids.length) {
      throw new ConflictException('An unbilled amount was closed or billed meanwhile, or is in another currency. Reload the page and check again.');
    }
    const covered = rows.reduce((sum, r) => sum.add(r.amount), new Prisma.Decimal(0));
    if (covered.gt(bill.total)) {
      throw new BadRequestException(
        `This bill is ${bill.total.toFixed(2)} ${bill.currency}, less than the ${covered.toFixed(2)} ${bill.currency} not billed yet that it should include. Raise the bill, or answer No and close the amount in Receivables with a reason.`,
      );
    }
    for (const r of rows) {
      await this.audit.recordInTx(tx, { entityType: 'UNBILLED_OUTSTANDING', entityId: r.id, action: 'UNBILLED_BILLED', actorUserId: userId, reason: `Billed in ${bill.businessId}` });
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
      if (dto.lineItems) assertNoRegistrationFeeFromAcademics(bill.sourceDepartment, dto.lineItems);
      const discountText = dto.discountAmount ?? bill.discountAmount.toFixed(2);
      const { subtotal, discount, total } = this.figures(lineItems, discountText);

      const billingMonth = dto.billingMonth ? firstOfMonth(dto.billingMonth) : bill.billingMonth;
      if (bill.amountPaid.gt(0)) {
        const charges = (lines: typeof lineItems, d: Prisma.Decimal, month: Date | null, product: string | null, hours: Prisma.Decimal | null) =>
          JSON.stringify([
            this.lineItemRows(lines).map((l) => [l.type, l.description, l.quantity, new Prisma.Decimal(l.unitAmount).toFixed(2)]),
            d.toFixed(2),
            day(month),
            (product ?? '').trim(),
            hours?.toFixed(2) ?? null,
          ]);
        const was = charges(bill.lineItems.map((l) => ({ type: l.type, description: l.description, quantity: l.quantity, unitAmount: l.unitAmount.toFixed(2) })), bill.discountAmount, bill.billingMonth, bill.productName, bill.hoursPurchased);
        const now = charges(lineItems, discount, billingMonth, dto.productName ?? bill.productName, dto.hoursPurchased ? new Prisma.Decimal(dto.hoursPurchased) : bill.hoursPurchased);
        if (was !== now) throw new BadRequestException(PAID_BILL_LOCKED_MESSAGE);
      }
      if (total.lt(bill.amountPaid)) {
        throw new BadRequestException(
          `This bill already has ${bill.amountPaid.toFixed(2)} paid. It cannot be lowered below that; reverse a payment first.`,
        );
      }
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
          notes: dto.notes === undefined ? bill.notes : dto.notes.trim() || null,
          revision: { increment: 1 },
        },
      });
      await recomputeBill(tx, id);
      // A new due date also ends "call again", so the reminders follow it.
      if (dto.dueDate && dto.dueDate.slice(0, 10) !== day(bill.dueDate)) {
        const last = await tx.collectionFollowUp.findFirst({ where: { invoiceId: id, type: CollectionNoteType.CONTACT }, orderBy: { createdAt: 'desc' } });
        if (last?.outcome === ContactOutcome.NO_ANSWER) {
          await tx.collectionFollowUp.create({ data: { invoiceId: id, type: CollectionNoteType.CONTACT, outcome: ContactOutcome.PAY_LATER, nextFollowUpDate: new Date(dto.dueDate), createdBy: userId } });
        }
      }
      // Keep what changed, so the bill's history can say it in words.
      const before: Record<string, string | null> = {
        total: bill.total.toFixed(2),
        discount: bill.discountAmount.toFixed(2),
        dueDate: day(bill.dueDate),
        billingMonth: day(bill.billingMonth),
        productName: bill.productName,
        hoursPurchased: bill.hoursPurchased?.toFixed(2) ?? null,
        notes: bill.notes,
        lineItems: bill.lineItems.map((l) => `${l.quantity}x ${l.description} @ ${l.unitAmount.toFixed(2)}`).join('; '),
      };
      const after: Record<string, string | null> = {
        total: total.toFixed(2),
        discount: discount.toFixed(2),
        dueDate: dto.dueDate ? dto.dueDate.slice(0, 10) : before.dueDate,
        billingMonth: day(billingMonth),
        productName: dto.productName?.trim() ?? bill.productName,
        hoursPurchased: dto.hoursPurchased ? new Prisma.Decimal(dto.hoursPurchased).toFixed(2) : before.hoursPurchased,
        notes: dto.notes === undefined ? bill.notes : dto.notes.trim() || null,
        lineItems: this.lineItemRows(lineItems).map((l) => `${l.quantity}x ${l.description} @ ${l.unitAmount.toFixed(2)}`).join('; '),
      };
      const changed = Object.keys(after).filter((k) => after[k] !== before[k]);
      await this.audit.recordInTx(tx, {
        entityType: 'BILL',
        entityId: id,
        action: 'BILL_EDITED',
        actorUserId: userId,
        reason: dto.reason,
        oldValue: { ...pick(before, changed), total: before.total, dueDate: bill.dueDate, revision: bill.revision },
        newValue: { ...pick(after, changed), total: after.total, dueDate: dto.dueDate ?? bill.dueDate, revision: bill.revision + 1, changed },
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
      // Amounts this bill charged are owed without a bill again.
      const covered = await tx.unbilledOutstanding.findMany({ where: { billedInvoiceId: id, status: UnbilledStatus.BILLED }, select: { id: true } });
      for (const u of covered) {
        await tx.unbilledOutstanding.update({ where: { id: u.id }, data: { status: UnbilledStatus.OPEN, closedAt: null, closeReason: null, billedInvoiceId: null } });
        await this.audit.recordInTx(tx, { entityType: 'UNBILLED_OUTSTANDING', entityId: u.id, action: 'UNBILLED_REOPENED', actorUserId: userId, reason: `${bill.businessId} was cancelled: ${dto.reason}` });
      }
      // The quotation it came from can be sent again.
      if (bill.quotationId) await releaseQuotation(tx, bill.quotationId, 'REJECTED', `Bill cancelled: ${dto.reason}`);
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
    const scope = this.scopeOf(access);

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
          { student: { lead: { firstName: { contains: q, mode: 'insensitive' } } } },
          { student: { lead: { lastName: { contains: q, mode: 'insensitive' } } } },
        ],
      });
    }
    if (query.billType) and.push({ billType: query.billType });
    if (query.product) and.push({ productName: query.product });
    if (query.createdBy) and.push({ createdBy: query.createdBy });
    if (query.from || query.to) {
      if (query.from && query.to && query.from > query.to) throw new BadRequestException('The start date is after the end date');
      // Bill date is the day it was made, in the office's time (this server's), so "today" means today here.
      and.push({
        createdAt: {
          ...(query.from ? { gte: new Date(`${query.from}T00:00:00`) } : {}),
          ...(query.to ? { lt: nextDay(query.to) } : {}),
        },
      });
    }
    const todayStart = businessToday();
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
    const rows = page.data as unknown as BillRow[];
    const names = await this.names(rows.map((b) => b.createdBy));
    return { ...page, data: rows.map((b) => ({ ...this.present(b), creatorName: names.get(b.createdBy) ?? b.creator.email })) };
  }

  scopeOf(access: BillAccess): Prisma.InvoiceWhereInput {
    return access.readAll
      ? {}
      : { OR: [{ createdBy: access.userId }, this.collects(access), ...(access.readDepartments.length ? [{ sourceDepartment: { in: access.readDepartments } }] : [])] };
  }

  /** Choices for the bill and payment filters, limited to the bills this person may see. */
  async filterOptions(userId: string) {
    const access = await this.accessFor(userId);
    const where: Prisma.InvoiceWhereInput = { AND: [this.scopeOf(access), { billType: { not: null } }] };
    const [products, creators, submitters, verifiers] = await Promise.all([
      this.prisma.invoice.findMany({ where: { AND: [where, { productName: { not: null } }] }, distinct: ['productName'], select: { productName: true }, orderBy: { productName: 'asc' }, take: 200 }),
      this.prisma.invoice.findMany({ where, distinct: ['createdBy'], select: { createdBy: true }, take: 200 }),
      this.prisma.paymentSubmission.findMany({ where: { invoice: where }, distinct: ['submittedBy'], select: { submittedBy: true }, take: 200 }),
      this.prisma.paymentSubmission.findMany({ where: { invoice: where, verifiedBy: { not: null } }, distinct: ['verifiedBy'], select: { verifiedBy: true }, take: 200 }),
    ]);
    const ids = [...creators.map((c) => c.createdBy), ...submitters.map((s) => s.submittedBy), ...verifiers.map((v) => v.verifiedBy ?? '')];
    const names = await this.names(ids);
    const people = (list: string[]) => list.map((id) => ({ id, name: names.get(id) ?? 'Unknown user' })).sort((a, b) => a.name.localeCompare(b.name));
    return {
      products: products.map((p) => p.productName).filter((p): p is string => !!p),
      creators: people(creators.map((c) => c.createdBy)),
      submitters: people(submitters.map((s) => s.submittedBy)),
      verifiers: people(verifiers.map((v) => v.verifiedBy).filter((v): v is string => !!v)),
    };
  }

  /** People's names (employee name, else email) for showing who did what. */
  async names(userIds: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(userIds.filter(Boolean))];
    const map = new Map<string, string>();
    if (unique.length === 0) return map;
    const users = await this.prisma.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } },
    });
    for (const u of users) map.set(u.id, u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email);
    return map;
  }

  async get(id: string, userId: string) {
    const access = await this.accessFor(userId);
    const bill = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        ...BILL_INCLUDE,
        collections: { orderBy: { createdAt: 'asc' }, include: { receipts: true, account: { select: { id: true, name: true } } } },
        paymentSubmissions: { orderBy: { submittedAt: 'desc' }, include: { paidIntoAccount: { select: { id: true, name: true, type: true } } } },
      },
    });
    if (!bill || !(await this.canOpen(bill, access))) throw new NotFoundException('Bill not found');
    const [lead, events] = await Promise.all([
      bill.student.leadId ? this.prisma.lead.findUnique({ where: { id: bill.student.leadId }, select: { firstName: true, lastName: true } }) : null,
      // The bill's own events, plus what happened to the payments made against it.
      this.prisma.auditEvent.findMany({
        where: {
          OR: [
            { entityType: 'BILL', entityId: id },
            { entityType: 'PAYMENT_SUBMISSION', entityId: { in: bill.paymentSubmissions.map((s) => s.id) } },
            { entityType: 'COLLECTION', entityId: { in: bill.collections.map((c) => c.id) } },
          ],
        },
        orderBy: { timestamp: 'desc' },
        take: 100,
      }),
    ]);
    const names = await this.names([bill.createdBy, ...events.map((e) => e.actorUserId ?? '')]);
    return {
      ...this.present(bill),
      creatorName: names.get(bill.createdBy) ?? bill.creator.email,
      parentName: lead ? [lead.firstName, lead.lastName].filter(Boolean).join(' ') || null : null,
      history: events.map((e) => ({
        id: e.id,
        action: e.action,
        at: e.timestamp,
        by: e.actorUserId ? names.get(e.actorUserId) ?? 'Unknown user' : 'System',
        reason: e.reason,
        oldValue: e.oldValue,
        newValue: e.newValue,
      })),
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
      notes: b.notes,
      createdAt: b.createdAt,
      createdBy: b.createdBy,
      quotation: b.quotation,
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

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** The day after a YYYY-MM-DD, at local midnight: the end of an inclusive date range. */
function nextDay(value: string) {
  const d = new Date(`${value}T00:00:00`);
  d.setDate(d.getDate() + 1);
  return d;
}

function pick(values: Record<string, string | null>, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, values[k]]));
}
