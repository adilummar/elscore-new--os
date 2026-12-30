import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BillSourceDepartment, BillType, Currency, InvoiceStatus, Prisma, VerificationStatus } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { needsHead } from '../../../common/quotation-check';
import { FIRST_SALE_OPEN } from '../../mentoring/unpaid-start';
import { businessToday, businessTodayIso } from '../business-day';
import { assertNotSameBill, lockStudent } from '../duplicate.util';

import { assertNoRegistrationFeeFromAcademics, BillService } from './bill.service';
import { SendQuotationPaymentDto } from './dto/income.dto';
import { firstOfMonth, lockBill } from './income.util';
import { PaymentAlertsService } from './payment-alerts.service';
import { assertPaymentDetails, paidInto } from './payment-verification.service';
import { billLinesFromQuotation, releaseQuotation, splitExtra } from './quotation-flow.util';

/**
 * "Parent paid" on a quotation (owner decision 2026-12-22). One action creates the bill at the quotation's
 * price and hands the payment to Finance, so nobody retypes an amount and Finance checks once. The caller
 * (QuotationService) has already checked that this person may work on the student.
 */
@Injectable()
export class QuotationPaymentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
    private readonly bills: BillService,
    private readonly alerts: PaymentAlertsService,
  ) {}

  async send(quotationId: string, dto: SendQuotationPaymentDto, userId: string) {
    assertPaymentDetails(dto);
    const paid = new Prisma.Decimal(dto.amountReceived);
    if (paid.lte(0)) throw new BadRequestException('Amount must be greater than zero');
    const access = await this.bills.accessFor(userId);

    const submissionId = await this.prisma.$transaction(async (tx) => {
      const found = await tx.quotation.findUnique({ where: { id: quotationId }, select: { studentId: true } });
      if (!found) throw new NotFoundException('Quotation not found');
      // Everything about one student's first sale happens one at a time.
      await lockStudent(tx, found.studentId);
      const q = await tx.quotation.findUniqueOrThrow({ where: { id: quotationId }, include: { lineItems: true, student: { select: { businessId: true } } } });
      if (q.sentToFinanceAt) throw new ConflictException('This quotation was already sent to Finance.');
      if (needsHead(q)) {
        throw new ConflictException(
          q.headCheck === 'REJECTED' ? 'The Sales Head rejected this quotation. Correct it, then they verify it again.' : 'The Sales Head has not verified this quotation yet.',
        );
      }
      if (q.status !== 'GENERATED') throw new BadRequestException('Generate the quotation before sending it.');
      if (q.currency !== Currency.AED && q.currency !== Currency.INR) throw new BadRequestException(`Finance cannot bill in ${q.currency}`);

      // Enrolled before any payment is still the first sale: Sales sends it, with the registration fee.
      const handedOver =
        (await tx.enrollmentHandover.count({ where: { studentId: q.studentId } })) > 0 &&
        (await tx.enrollmentHandover.count({ where: { studentId: q.studentId, ...FIRST_SALE_OPEN } })) === 0;
      const department = handedOver ? BillSourceDepartment.ACADEMICS : BillSourceDepartment.SALES;
      if (!access.createDepartments.includes(department)) {
        throw new ForbiddenException(
          handedOver
            ? 'This student is with Mentoring now, so the Mentor sends the payment. To collect the rest of the first payment, open its bill.'
            : 'Sales sends the first payment for a student.',
        );
      }
      if (handedOver && q.registrationFee.gt(0)) {
        throw new BadRequestException('This quotation still has the registration fee, which was collected with the first payment. Generate a new quotation and send that one.');
      }

      if (!handedOver) {
        // The first sale carries the registration fee, so only one quotation per student may be with Finance or accepted.
        const other = await tx.quotation.findFirst({
          where: { studentId: q.studentId, id: { not: q.id }, sentToFinanceAt: { not: null } },
          select: { quotationNumber: true, financeAcceptedAt: true },
        });
        if (other) {
          throw new ConflictException(
            other.financeAcceptedAt
              ? `${other.quotationNumber} was already accepted for this student. To collect more on it, submit the payment on its bill.`
              : `${other.quotationNumber} is already with Finance for this student. Ask Finance to reject it first, or withdraw it if it was returned.`,
          );
        }
      }

      const billingMonth = handedOver ? firstOfMonth(dto.billingMonth ?? businessTodayIso().slice(0, 7)) : null;
      if (billingMonth) {
        const clash = await tx.invoice.findFirst({
          where: { studentId: q.studentId, billType: BillType.RECURRING_TUITION, billingMonth, status: { not: InvoiceStatus.VOIDED } },
          select: { businessId: true },
        });
        if (clash) throw new ConflictException(`${clash.businessId} already bills this student for that month. Submit the payment on that bill, or choose another month.`);
      }

      const lineItems = billLinesFromQuotation(q);
      assertNoRegistrationFeeFromAcademics(department, lineItems);
      const total = lineItems.reduce((sum, l) => sum.add(l.totalAmount), new Prisma.Decimal(0));
      if (total.lte(0)) throw new BadRequestException('The quotation has nothing to pay');
      const billType = handedOver ? BillType.RECURRING_TUITION : BillType.NEW_SALE;
      await assertNotSameBill(tx, { studentId: q.studentId, billType, billingMonth, total, hours: null, confirmed: dto.confirmDuplicate });
      const { amount, extra } = splitExtra(paid, total);
      const partPaid = amount.lt(total);
      if (partPaid && !dto.restDueDate) throw new BadRequestException('The parent paid part of it. Add the date the rest is due.');
      const dueDate = partPaid ? new Date(`${(dto.restDueDate as string).slice(0, 10)}T00:00:00Z`) : businessToday();
      if (partPaid && dueDate < businessToday()) throw new BadRequestException('The date the rest is due cannot be in the past');

      const now = new Date();
      const businessId = await this.idGenerator.nextIdInTx(tx, 'INV');
      const bill = await tx.invoice.create({
        data: {
          businessId,
          quotationId: q.id,
          studentId: q.studentId,
          leadId: q.leadId,
          status: InvoiceStatus.ISSUED,
          subtotal: total,
          discountAmount: new Prisma.Decimal(0),
          total,
          amountPaid: new Prisma.Decimal(0),
          outstanding: total,
          currency: q.currency,
          sourceDepartment: department,
          billType,
          billingMonth,
          dueDate,
          hoursPurchased: q.lineItems.reduce((sum, l) => sum.add(l.monthlyHours), new Prisma.Decimal(0)),
          productName: handedOver ? 'Monthly tuition' : 'First month and registration',
          notes: `Made from quotation ${q.quotationNumber}`,
          createdBy: userId,
          issuedBy: userId,
          issuedAt: now,
          lineItems: { create: lineItems },
        },
      });
      const submission = await tx.paymentSubmission.create({
        data: {
          businessId: await this.idGenerator.nextIdInTx(tx, 'SUB'),
          invoiceId: bill.id,
          submittedBy: userId,
          currency: q.currency,
          amountReceived: amount,
          extraReceived: extra,
          paymentDate: new Date(dto.paymentDate),
          paymentMethod: dto.paymentMethod,
          ...(await paidInto(tx, dto, q.currency)),
          transactionReference: dto.transactionReference?.trim() || null,
          evidenceUrl: dto.evidenceUrl?.trim() || null,
          billRevision: bill.revision,
          idempotencyKey: `quotation:${bill.id}`,
        },
      });
      await tx.quotation.update({
        where: { id: q.id },
        data: {
          sentToFinanceAt: now,
          sentToFinanceById: userId,
          paymentScreenshotShared: true,
          financeDecision: null,
          financeDecisionReason: null,
          financeDecisionAt: null,
        },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'BILL',
        entityId: bill.id,
        action: 'BILL_CREATED',
        actorUserId: userId,
        newValue: { businessId, department, total: total.toFixed(2), currency: q.currency, student: q.student.businessId, quotation: q.quotationNumber, ...(dto.confirmDuplicate ? { confirmedNotDuplicate: true } : {}) },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'PAYMENT_SUBMISSION',
        entityId: submission.id,
        action: 'PAYMENT_SUBMITTED',
        actorUserId: userId,
        newValue: { businessId: submission.businessId, bill: businessId, amount: amount.toFixed(2), extra: extra?.toFixed(2) ?? null, currency: q.currency },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'Quotation',
        entityId: q.id,
        action: 'QUOTATION_SENT_TO_FINANCE',
        actorUserId: userId,
        newValue: { quotationNumber: q.quotationNumber, bill: businessId, payment: submission.businessId },
      });
      return submission.id;
    });
    await this.alerts.submitted(submissionId);
  }

  /** The sender takes back a quotation Finance returned, e.g. when the parent changed the subjects. */
  async withdraw(quotationId: string, reason: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const bill = await tx.invoice.findFirst({ where: { quotationId, status: { not: InvoiceStatus.VOIDED } }, select: { id: true } });
      if (!bill) throw new NotFoundException('This quotation is not with Finance');
      await lockBill(tx, bill.id);
      const live = await tx.invoice.findUniqueOrThrow({ where: { id: bill.id }, include: { paymentSubmissions: { select: { id: true, verification: true } } } });
      const open = live.paymentSubmissions.filter((s) => s.verification === VerificationStatus.PENDING_VERIFICATION);
      if (live.amountPaid.gt(0)) throw new ConflictException('Finance already verified a payment on this quotation');
      if (open.length > 0) throw new ConflictException('Finance is checking this payment. Ask them to return or reject it.');
      const returned = live.paymentSubmissions.filter((s) => s.verification === VerificationStatus.RETURNED);
      if (live.status === InvoiceStatus.VOIDED || returned.length === 0) throw new ConflictException('Only a returned quotation can be withdrawn');

      await tx.paymentSubmission.updateMany({
        where: { id: { in: returned.map((s) => s.id) }, verification: VerificationStatus.RETURNED },
        data: { verification: VerificationStatus.REJECTED, verificationNote: `Withdrawn by the sender: ${reason}` },
      });
      await tx.invoice.update({
        where: { id: bill.id },
        data: { status: InvoiceStatus.VOIDED, voidedAt: new Date(), cancelReason: `Quotation withdrawn: ${reason}`, revision: { increment: 1 } },
      });
      await releaseQuotation(tx, quotationId, 'WITHDRAWN', reason);
      await this.audit.recordInTx(tx, { entityType: 'BILL', entityId: bill.id, action: 'BILL_CANCELLED', actorUserId: userId, reason });
      await this.audit.recordInTx(tx, { entityType: 'Quotation', entityId: quotationId, action: 'QUOTATION_WITHDRAWN', actorUserId: userId, reason });
    });
  }
}
