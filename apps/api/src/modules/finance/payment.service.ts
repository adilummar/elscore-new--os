import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { InvoiceStatus, PaymentStatus, RefundStatus, InstallmentStatus, Prisma } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';

import { AuditService } from '../../common/audit/audit.service';
import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

import { RecordPaymentDto, ReversePaymentDto, RequestRefundDto } from './dto/payment.dto';


@Injectable()
export class PaymentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly auditService: AuditService,
  ) {}

  // recordPayment / reversePayment were removed: money is now recorded by verifying a payment
  // submission (income/payment-verification.service.ts) and corrected by reversing the collection.

  async requestRefund(dto: RequestRefundDto, actorUserId: string) {
    // Basic refund request logic
    const payment = await this.prisma.payment.findUnique({
      where: { id: dto.paymentId },
      include: { invoice: { include: { lineItems: true } } },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    
    // Calculate max refundable
    const refunds = await this.prisma.refund.aggregate({
      where: { paymentId: payment.id, status: { in: ['REQUESTED', 'APPROVED', 'EXECUTED'] } },
      _sum: { amount: true },
    });
    const alreadyRefunded = refunds._sum.amount || new Decimal(0);
    const maxRefundable = payment.amount.sub(alreadyRefunded);

    if (new Decimal(dto.amount).greaterThan(maxRefundable)) {
      throw new BadRequestException('Refund amount exceeds refundable payment balance');
    }

    // Reg fee restriction
    const regFees = payment.invoice.lineItems
      .filter((l: { type: string; totalAmount: Decimal }) => l.type === 'REGISTRATION_FEE')
      .reduce((sum: Decimal, l: { type: string; totalAmount: Decimal }) => sum.add(l.totalAmount), new Decimal(0));
    
    // Theoretical max refundable on invoice overall is total - regfee
    // Calculate how much the invoice can refund across all payments
    const totalPaymentsReceived = payment.invoice.amountPaid; // Actually this might include the current payment, but refund is per payment
    // A simpler strictly compliant business rule:
    // We determine the maximum refundable for THIS specific payment based on proportional allocation,
    // or simply total invoice refundable limit.
    // If invoice total is 2500, reg fee is 500, max overall refundable is 2000.
    // We must ensure that (all requested/approved/executed refunds on the invoice) + dto.amount <= invoice.total - regFees.

    const allInvoiceRefunds = await this.prisma.refund.aggregate({
      where: { 
        payment: { invoiceId: payment.invoiceId },
        status: { in: ['REQUESTED', 'APPROVED', 'EXECUTED'] }
      },
      _sum: { amount: true }
    });
    const totalRefundedOnInvoice = allInvoiceRefunds._sum.amount || new Decimal(0);
    const invoiceMaxRefundable = payment.invoice.total.sub(regFees);

    if (totalRefundedOnInvoice.add(dto.amount).greaterThan(invoiceMaxRefundable)) {
      throw new BadRequestException('Cannot refund registration fee amounts.');
    }
    
    const refund = await this.prisma.refund.create({
      data: {
        paymentId: payment.id,
        amount: dto.amount,
        reason: dto.reason,
        status: RefundStatus.REQUESTED,
        requestedBy: actorUserId,
      },
    });

    await this.auditService.record({
      action: 'REFUND_REQUESTED',
      actorUserId,
      entityId: refund.id,
      entityType: 'REFUND',
    });

    return refund;
  }
}
