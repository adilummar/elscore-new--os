import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  BillSourceDepartment,
  CollectionStatus,
  Currency,
  FinanceAccountStatus,
  FinanceAccountType,
  InvoiceStatus,
  LedgerSourceModule,
  Prisma,
  VerificationStatus,
} from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { paginate } from '../../../common/pagination/paginate.util';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';
import { businessToday } from '../business-day';
import { LedgerService } from '../cash-bank/ledger.service';
import { assertNotSamePayment, LIVE_PAYMENT, looksLikeSamePayment, PaymentFacts } from '../duplicate.util';

import { BillAccess, BillService } from './bill.service';
import {
  ListSubmissionsQueryDto,
  ResubmitPaymentDto,
  ReverseCollectionDto,
  SubmitPaymentDto,
  VerifyPaymentDto,
} from './dto/income.dto';
import { lockBill, recomputeBill } from './income.util';
import { PaymentAlertsService } from './payment-alerts.service';
import { releaseQuotation, splitExtra } from './quotation-flow.util';

const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** Every payment needs something Finance can check, and a date that has happened. */
export function assertPaymentDetails(dto: { paymentDate: string; transactionReference?: string; evidenceUrl?: string }) {
  if (!dto.transactionReference?.trim() && !dto.evidenceUrl?.trim()) {
    throw new BadRequestException('Add a transaction reference or a link to the proof of payment');
  }
  if (startOfDay(new Date(dto.paymentDate)) > businessToday()) {
    throw new BadRequestException('The payment date cannot be in the future');
  }
}

/**
 * Where the submitter says the money went. A chosen account must be open and in the bill's currency, as Finance could not verify
 * into it otherwise, and its own type (bank or cash) is what is recorded.
 */
export async function paidInto(tx: PrismaTxClient, dto: { accountId?: string; receivedInto: FinanceAccountType }, currency: Currency) {
  if (!dto.accountId) return { receivedInto: dto.receivedInto, paidIntoAccountId: null };
  const account = await tx.financeAccount.findUnique({ where: { id: dto.accountId } });
  if (!account || account.status !== FinanceAccountStatus.ACTIVE) throw new BadRequestException('That account is not open any more. Choose another one.');
  if (account.currency !== currency) throw new BadRequestException(`This payment is in ${currency}. Choose an account in ${currency}.`);
  return { receivedInto: account.type, paidIntoAccountId: account.id };
}

/**
 * Payments still waiting for Finance count against what can be sent, so one payment is not sent twice.
 * Call with the bill locked. A payment Finance sent back is not waiting, so it does not count.
 */
async function assertNotAlreadyWaiting(tx: PrismaTxClient, billId: string, paid: Prisma.Decimal) {
  const bill = await tx.invoice.findUniqueOrThrow({ where: { id: billId }, select: { outstanding: true, currency: true } });
  const waiting = await tx.paymentSubmission.findMany({
    where: { invoiceId: billId, verification: VerificationStatus.PENDING_VERIFICATION },
    select: { businessId: true, amountReceived: true },
    orderBy: { submittedAt: 'asc' },
  });
  if (bill.outstanding.lte(0)) throw new ConflictException('This bill is already paid in full');
  if (waiting.length === 0) return;
  const total = waiting.reduce((sum, w) => sum.add(w.amountReceived), new Prisma.Decimal(0));
  const left = bill.outstanding.sub(total);
  if (paid.lte(left)) return;
  const already = `${bill.currency} ${total.toFixed(2)} is already waiting for Finance on this bill (${waiting.map((w) => w.businessId).join(', ')})`;
  throw new ConflictException(
    left.lte(0) ? `${already}. Nothing more can be sent until Finance checks it.` : `${already}. Only ${bill.currency} ${left.toFixed(2)} more can be sent.`,
  );
}

/**
 * Sales/Academics submit payment proof; Finance verifies it. Only a verified submission becomes an
 * official Collection: that is the one moment money counts, posts to the ledger and earns a receipt.
 * Bill amounts are always recalculated from collections (never typed).
 */
@Injectable()
export class PaymentVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly bills: BillService,
    private readonly alerts: PaymentAlertsService,
  ) {}

  /** Only what the payment form needs: who sends payments may not see balances. */
  paymentAccounts(currency: Currency) {
    return this.prisma.financeAccount.findMany({
      where: { currency, status: FinanceAccountStatus.ACTIVE },
      select: { id: true, name: true, type: true },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    });
  }

  // ── Submit ──────────────────────────────────────────────────────────────────

  async submit(billId: string, dto: SubmitPaymentDto, userId: string) {
    const access = await this.bills.accessFor(userId);
    const bill = await this.prisma.invoice.findUnique({ where: { id: billId } });
    if (!bill || bill.billType === null || !(await this.bills.canOpen(bill, access))) throw new NotFoundException('Bill not found');
    await this.assertStillMentor(bill, access);

    const paid = new Prisma.Decimal(dto.amountReceived);
    assertPaymentDetails(dto);
    if (bill.status === InvoiceStatus.VOIDED) throw new BadRequestException('This bill is cancelled');
    if (paid.lte(0)) throw new BadRequestException('Amount must be greater than zero');
    // On a quotation's bill the parent may pay more than is owed: the extra is noted, not billed.
    const { amount, extra } = bill.quotationId && bill.outstanding.gt(0) ? splitExtra(paid, bill.outstanding) : { amount: paid, extra: null };
    if (amount.gt(bill.outstanding)) {
      throw new BadRequestException(`This is more than the ${bill.outstanding.toFixed(2)} still owed on the bill`);
    }

    const sameKey = async (db: PrismaTxClient | PrismaService) => {
      const existing = await db.paymentSubmission.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (existing && (existing.invoiceId !== billId || !existing.amountReceived.equals(amount))) {
        throw new ConflictException('This key was already used for a different payment submission');
      }
      return existing;
    };
    const existing = await sameKey(this.prisma);
    if (existing) return existing;

    const { created, isNew } = await this.prisma.$transaction(async (tx) => {
      // One at a time per bill, so two people (or two tabs) cannot both send the same payment.
      await lockBill(tx, billId);
      const raced = await sameKey(tx);
      if (raced) return { created: raced, isNew: false };
      await assertNotAlreadyWaiting(tx, billId, paid);
      await assertNotSamePayment(tx, billId, { ...dto, paid, confirmed: dto.confirmDuplicate });
      const businessId = await this.idGenerator.nextIdInTx(tx, 'SUB');
      const submission = await tx.paymentSubmission.create({
        data: {
          businessId,
          invoiceId: billId,
          submittedBy: userId,
          currency: bill.currency,
          amountReceived: amount,
          extraReceived: extra,
          paymentDate: new Date(dto.paymentDate),
          paymentMethod: dto.paymentMethod.trim(),
          ...(await paidInto(tx, dto, bill.currency)),
          transactionReference: dto.transactionReference?.trim() || null,
          evidenceUrl: dto.evidenceUrl?.trim() || null,
          billRevision: bill.revision,
          idempotencyKey: dto.idempotencyKey,
        },
      });
      if (dto.restDueDate && bill.quotationId) {
        const [{ outstanding }, waiting] = await Promise.all([
          tx.invoice.findUniqueOrThrow({ where: { id: billId }, select: { outstanding: true } }),
          tx.paymentSubmission.aggregate({ where: { invoiceId: billId, verification: VerificationStatus.PENDING_VERIFICATION }, _sum: { amountReceived: true } }),
        ]);
        if (outstanding.gt(waiting._sum.amountReceived ?? 0)) await this.bills.saveNextPayment(tx, billId, { outcome: 'PROMISED_TO_PAY', date: dto.restDueDate }, userId);
      }
      await this.audit.recordInTx(tx, {
        entityType: 'PAYMENT_SUBMISSION',
        entityId: submission.id,
        action: 'PAYMENT_SUBMITTED',
        actorUserId: userId,
        newValue: { businessId, bill: bill.businessId, amount: amount.toFixed(2), currency: bill.currency, ...(dto.confirmDuplicate ? { confirmedNotDuplicate: true } : {}) },
      });
      return { created: submission, isNew: true };
    });
    if (isNew) await this.alerts.submitted(created.id);
    return created;
  }

  /** The submitter fixes a RETURNED submission and sends it back to Finance. */
  async resubmit(id: string, dto: ResubmitPaymentDto, userId: string) {
    assertPaymentDetails(dto);
    const paid = new Prisma.Decimal(dto.amountReceived);
    const found = await this.prisma.paymentSubmission.findUnique({ where: { id }, select: { invoiceId: true } });
    if (!found) throw new NotFoundException('Submission not found');
    const sent = await this.prisma.$transaction(async (tx) => {
      await lockBill(tx, found.invoiceId);
      const submission = await tx.paymentSubmission.findUniqueOrThrow({ where: { id }, include: { invoice: true } });
      if (submission.submittedBy !== userId) throw new ForbiddenException('Only the person who submitted this can correct it');
      if (submission.verification !== VerificationStatus.RETURNED) throw new ConflictException('Only returned submissions can be corrected');
      if (submission.invoice.status === InvoiceStatus.VOIDED) throw new BadRequestException('This bill is cancelled');
      await assertNotAlreadyWaiting(tx, submission.invoiceId, paid);
      await assertNotSamePayment(tx, submission.invoiceId, { ...dto, paid, confirmed: dto.confirmDuplicate, exceptId: id });
      const owed = submission.invoice.outstanding;
      const { amount, extra } = submission.invoice.quotationId && owed.gt(0) ? splitExtra(paid, owed) : { amount: paid, extra: null };
      if (amount.lte(0) || amount.gt(submission.invoice.outstanding)) {
        throw new BadRequestException(`Amount must be between 0.01 and the ${submission.invoice.outstanding.toFixed(2)} still owed`);
      }
      const updated = await tx.paymentSubmission.update({
        where: { id },
        data: {
          amountReceived: amount,
          extraReceived: extra,
          pendingSince: new Date(),
          paymentDate: new Date(dto.paymentDate),
          paymentMethod: dto.paymentMethod.trim(),
          ...(await paidInto(tx, dto, submission.currency)),
          transactionReference: dto.transactionReference?.trim() || null,
          evidenceUrl: dto.evidenceUrl?.trim() || null,
          billRevision: submission.invoice.revision,
          verification: VerificationStatus.PENDING_VERIFICATION,
          verificationNote: null,
        },
      });
      if (submission.invoice.quotationId) {
        await tx.quotation.updateMany({
          where: { id: submission.invoice.quotationId, financeDecision: 'RETURNED' },
          data: { financeDecision: null, financeDecisionReason: null, financeDecisionAt: null },
        });
      }
      await this.audit.recordInTx(tx, {
        entityType: 'PAYMENT_SUBMISSION',
        entityId: id,
        action: 'PAYMENT_RESUBMITTED',
        actorUserId: userId,
      });
      return updated;
    });
    await this.alerts.submitted(sent.id);
    return sent;
  }

  // ── Finance review ──────────────────────────────────────────────────────────

  /**
   * Without a status this is the verification queue: pending only, oldest first. With one (or ALL) it is
   * the payments list: newest first, filtered by who submitted, who verified, when and where it was paid.
   */
  async list(query: ListSubmissionsQueryDto) {
    const queue = !query.status;
    const and: Prisma.PaymentSubmissionWhereInput[] = [];
    if (queue) and.push({ verification: VerificationStatus.PENDING_VERIFICATION });
    else if (query.status !== 'ALL') and.push({ verification: query.status });
    if (query.submittedBy) and.push({ submittedBy: query.submittedBy });
    if (query.verifiedBy) and.push({ verifiedBy: query.verifiedBy });
    if (query.receivedInto) and.push({ receivedInto: query.receivedInto });
    if (query.department) and.push({ invoice: { sourceDepartment: query.department } });
    if (query.from || query.to) {
      if (query.from && query.to && query.from > query.to) throw new BadRequestException('The start date is after the end date');
      const end = query.to ? new Date(`${query.to}T00:00:00`) : null;
      end?.setDate(end.getDate() + 1);
      and.push({ submittedAt: { ...(query.from ? { gte: new Date(`${query.from}T00:00:00`) } : {}), ...(end ? { lt: end } : {}) } });
    }
    if (query.search?.trim()) {
      const q = query.search.trim();
      and.push({
        OR: [
          { businessId: { contains: q, mode: 'insensitive' } },
          { transactionReference: { contains: q, mode: 'insensitive' } },
          { invoice: { businessId: { contains: q, mode: 'insensitive' } } },
          { invoice: { student: { firstName: { contains: q, mode: 'insensitive' } } } },
          { invoice: { student: { lastName: { contains: q, mode: 'insensitive' } } } },
        ],
      });
    }
    const page = await paginate(this.prisma.paymentSubmission as never, {
      where: { AND: and },
      orderBy: queue ? [{ submittedAt: 'asc' }, { id: 'asc' }] : [{ submittedAt: 'desc' }, { id: 'desc' }],
      include: {
        paidIntoAccount: { select: { id: true, name: true, type: true } },
        invoice: {
          select: {
            id: true,
            businessId: true,
            currency: true,
            total: true,
            outstanding: true,
            dueDate: true,
            revision: true,
            productName: true,
            sourceDepartment: true,
            student: { select: { id: true, businessId: true, firstName: true, lastName: true } },
            quotation: { select: { id: true, quotationNumber: true, quotationNotes: true, offerReason: true } },
          },
        },
      },
      limit: query.limit,
      cursor: query.cursor,
    });
    const rows = page.data as unknown as Array<{ id: string; submittedBy: string; verifiedBy: string | null; billRevision: number; invoiceId: string; invoice: { revision: number } } & PaymentFacts>;
    const names = await this.bills.names(rows.flatMap((s) => [s.submittedBy, s.verifiedBy ?? '']));
    const [sameReference, samePayment] = await Promise.all([this.sameReference(rows), this.samePayment(rows)]);
    return {
      ...page,
      data: rows.map((s) => ({
        ...s,
        sameReference: sameReference.get(s.id) ?? [],
        samePayment: samePayment.get(s.id) ?? [],
        submittedByName: names.get(s.submittedBy) ?? 'Unknown user',
        verifiedByName: s.verifiedBy ? names.get(s.verifiedBy) ?? 'Unknown user' : null,
        billChanged: s.billRevision !== s.invoice.revision,
      })),
    };
  }

  /** Other payments on the same bill that look like this one entered twice (same amount, reference or proof). */
  private async samePayment(rows: Array<{ id: string; invoiceId: string } & PaymentFacts>): Promise<Map<string, string[]>> {
    if (rows.length === 0) return new Map();
    const others = await this.prisma.paymentSubmission.findMany({
      where: { invoiceId: { in: [...new Set(rows.map((r) => r.invoiceId))] }, ...LIVE_PAYMENT },
      orderBy: { submittedAt: 'asc' },
    });
    return new Map(rows.map((r) => [r.id, others.filter((o) => o.id !== r.id && o.invoiceId === r.invoiceId && looksLikeSamePayment(r, o)).map((o) => o.businessId)]));
  }

  /**
   * Bills of other payments with the same bank reference. A warning only: one transfer can cover two children, so
   * Finance decides. Payments on the same bill are in samePayment.
   */
  private async sameReference(rows: Array<{ id: string; invoiceId: string; transactionReference: string | null }>): Promise<Map<string, string[]>> {
    const found = new Map<string, string[]>();
    const refs = [...new Set(rows.map((r) => r.transactionReference?.trim()).filter((r): r is string => !!r))];
    if (refs.length === 0) return found;
    const others = await this.prisma.paymentSubmission.findMany({
      where: { verification: { not: VerificationStatus.REJECTED }, OR: refs.map((r) => ({ transactionReference: { equals: r, mode: 'insensitive' as const } })) },
      select: { id: true, invoiceId: true, transactionReference: true, invoice: { select: { businessId: true } } },
    });
    for (const r of rows) {
      const ref = r.transactionReference?.trim().toLowerCase();
      if (!ref) continue;
      const same = others.filter((o) => o.invoiceId !== r.invoiceId && o.transactionReference?.trim().toLowerCase() === ref).map((o) => o.invoice.businessId);
      if (same.length > 0) found.set(r.id, [...new Set(same)]);
    }
    return found;
  }

  /** Verify: creates the official collection, posts the money to the chosen account, and issues the receipt. */
  async verify(id: string, dto: VerifyPaymentDto, userId: string) {
    const preview = await this.prisma.paymentSubmission.findUnique({ where: { id } });
    if (!preview) throw new NotFoundException('Submission not found');
    if (preview.submittedBy === userId) throw new ForbiddenException('You cannot verify a payment you submitted yourself');

    const done = await this.prisma.$transaction(async (tx) => {
      await lockBill(tx, preview.invoiceId);

      const claimed = await tx.paymentSubmission.updateMany({
        where: { id, verification: VerificationStatus.PENDING_VERIFICATION },
        data: { verification: VerificationStatus.VERIFIED, verifiedBy: userId, verifiedAt: new Date(), verificationNote: dto.note ?? null },
      });
      if (claimed.count === 0) throw new ConflictException('This payment was already handled');

      const submission = await tx.paymentSubmission.findUniqueOrThrow({ where: { id } });
      const bill = await tx.invoice.findUniqueOrThrow({ where: { id: submission.invoiceId }, include: { lineItems: true, student: true } });
      if (bill.status === InvoiceStatus.VOIDED) throw new BadRequestException('This bill was cancelled');
      if (submission.billRevision !== bill.revision && !dto.confirmBillChange) {
        throw new BadRequestException('The bill was edited after this payment was submitted. Re-check the amount, then confirm.');
      }

      const account = await tx.financeAccount.findUnique({ where: { id: dto.accountId } });
      if (!account) throw new NotFoundException('Account not found');
      if (account.status !== FinanceAccountStatus.ACTIVE) throw new BadRequestException('That account is closed');
      if (account.currency !== bill.currency) {
        throw new BadRequestException(`This bill is in ${bill.currency}; choose a ${bill.currency} account`);
      }
      if (startOfDay(submission.paymentDate) < account.openingBalanceDate) {
        throw new BadRequestException('The payment date is before this account was opened in the system');
      }

      const paidSoFar = (await tx.collection.aggregate({ where: { invoiceId: bill.id, status: CollectionStatus.POSTED }, _sum: { amount: true } }))._sum.amount ?? new Prisma.Decimal(0);
      const stillOwed = bill.total.sub(paidSoFar);
      if (submission.amountReceived.gt(stillOwed)) {
        throw new BadRequestException(`Only ${stillOwed.toFixed(2)} is still owed on this bill; this payment is ${submission.amountReceived.toFixed(2)}`);
      }

      // Money moves here: one ledger entry on the account that actually received it.
      const entryDate = await this.ledger.firstOpenDate(tx, [account.id], submission.paymentDate);
      const studentName = [bill.student.firstName, bill.student.lastName].filter(Boolean).join(' ');
      const entry = await this.ledger.postInTx(tx, {
        accountId: account.id,
        direction: 'MONEY_IN',
        amount: submission.amountReceived,
        entryDate,
        description: `Payment for ${bill.businessId} (${studentName})`,
        sourceModule: LedgerSourceModule.INCOME,
        sourceRecordType: 'PAYMENT_SUBMISSION',
        sourceRecordId: submission.id,
        category: 'COLLECTION',
        paymentMethod: submission.paymentMethod,
        bankReference: submission.transactionReference ?? undefined,
        evidenceRef: submission.evidenceUrl ?? undefined,
        idempotencyKey: `collection:${submission.id}`,
        actorUserId: userId,
      });

      const collection = await tx.collection.create({
        data: {
          businessId: await this.idGenerator.nextIdInTx(tx, 'COL'),
          invoiceId: bill.id,
          studentId: bill.studentId,
          submissionId: submission.id,
          accountId: account.id,
          ledgerEntryId: entry.id,
          amount: submission.amountReceived,
          currency: bill.currency,
          collectedAt: submission.paymentDate,
          verifiedBy: userId,
        },
      });
      const updatedBill = await recomputeBill(tx, bill.id);
      const receipt = await tx.receipt.create({
        data: { businessId: await this.idGenerator.nextIdInTx(tx, 'RCT'), collectionId: collection.id, amount: collection.amount },
      });
      await this.awardTargetCredit(tx, bill, updatedBill.amountPaid, collection.id);
      if (bill.quotationId) {
        // The first verified payment is what accepts the quotation.
        const accepted = await tx.quotation.updateMany({
          where: { id: bill.quotationId, financeAcceptedAt: null },
          data: { financeAcceptedAt: new Date(), financeAcceptedById: userId, financeDecision: null, financeDecisionReason: null, financeDecisionAt: null },
        });
        if (accepted.count > 0) {
          await this.audit.recordInTx(tx, { entityType: 'Quotation', entityId: bill.quotationId, action: 'QUOTATION_ACCEPTED_BY_FINANCE', actorUserId: userId, newValue: { bill: bill.businessId, payment: submission.businessId } });
        }
      }

      await this.audit.recordInTx(tx, {
        entityType: 'COLLECTION',
        entityId: collection.id,
        action: 'PAYMENT_VERIFIED',
        actorUserId: userId,
        newValue: {
          collection: collection.businessId,
          bill: bill.businessId,
          amount: collection.amount.toFixed(2),
          account: account.businessId,
          receipt: receipt.businessId,
        },
      });
      return { collection, receipt, bill: { id: bill.id, businessId: bill.businessId, amountPaid: updatedBill.amountPaid, outstanding: updatedBill.outstanding, status: updatedBill.status } };
    });
    const { enrolment } = await this.alerts.verified(id, done.receipt.businessId, userId);
    return { ...done, enrolment };
  }

  /**
   * Reject (not valid) or return (fix and resubmit): both need a reason the submitter can read. Rejecting the
   * payment that came with a quotation cancels its unpaid bill, so the quotation can be sent again.
   */
  reject(id: string, note: string, userId: string) {
    return this.finishWithoutPosting(id, VerificationStatus.REJECTED, note, userId, 'PAYMENT_REJECTED');
  }

  returnToSubmitter(id: string, note: string, userId: string) {
    return this.finishWithoutPosting(id, VerificationStatus.RETURNED, note, userId, 'PAYMENT_RETURNED');
  }

  private async finishWithoutPosting(id: string, to: VerificationStatus, note: string, userId: string, action: string) {
    const found = await this.prisma.paymentSubmission.findUnique({ where: { id }, select: { invoiceId: true } });
    if (!found) throw new NotFoundException('Submission not found');
    const result = await this.prisma.$transaction(async (tx) => {
      await lockBill(tx, found.invoiceId);
      const claimed = await tx.paymentSubmission.updateMany({
        where: { id, verification: VerificationStatus.PENDING_VERIFICATION },
        data: { verification: to, verifiedBy: userId, verifiedAt: new Date(), verificationNote: note },
      });
      if (claimed.count === 0) throw new ConflictException('This payment was already handled');
      await this.audit.recordInTx(tx, { entityType: 'PAYMENT_SUBMISSION', entityId: id, action, actorUserId: userId, reason: note });

      const bill = await tx.invoice.findUniqueOrThrow({ where: { id: found.invoiceId }, include: { quotation: { select: { id: true, financeAcceptedAt: true } } } });
      if (bill.quotation && !bill.quotation.financeAcceptedAt) {
        if (to === VerificationStatus.RETURNED) {
          await tx.quotation.update({ where: { id: bill.quotation.id }, data: { financeDecision: 'RETURNED', financeDecisionReason: note, financeDecisionAt: new Date() } });
        } else {
          const open = await tx.paymentSubmission.count({
            where: { invoiceId: bill.id, verification: { in: [VerificationStatus.PENDING_VERIFICATION, VerificationStatus.RETURNED] } },
          });
          if (open === 0 && bill.amountPaid.lte(0) && bill.status !== InvoiceStatus.VOIDED) {
            await tx.invoice.update({
              where: { id: bill.id },
              data: { status: InvoiceStatus.VOIDED, voidedAt: new Date(), cancelReason: `Payment rejected: ${note}`, revision: { increment: 1 } },
            });
            await this.audit.recordInTx(tx, { entityType: 'BILL', entityId: bill.id, action: 'BILL_CANCELLED', actorUserId: userId, reason: `Payment rejected: ${note}` });
            await releaseQuotation(tx, bill.quotation.id, 'REJECTED', note);
          }
        }
      }
      return tx.paymentSubmission.findUniqueOrThrow({ where: { id } });
    });
    await this.alerts.sentBack(id, to === VerificationStatus.RETURNED ? 'RETURNED' : 'REJECTED', note, userId);
    return result;
  }

  // ── Reverse a verified collection ───────────────────────────────────────────

  /** Manager correction: reverses the ledger entry, voids the receipt, recalculates the bill and takes back target credit. */
  async reverseCollection(id: string, dto: ReverseCollectionDto, userId: string) {
    const { invoiceId, ...done } = await this.prisma.$transaction(async (tx) => {
      const collection = await tx.collection.findUnique({ where: { id } });
      if (!collection) throw new NotFoundException('Collection not found');
      await lockBill(tx, collection.invoiceId);
      const liveRefund = await tx.collectionRefund.count({ where: { collectionId: id, status: { in: ['REQUESTED', 'APPROVED'] } } });
      if (liveRefund > 0) throw new ConflictException('This collection has a refund request or an approved refund. Deal with the refund first.');

      const claimed = await tx.collection.updateMany({
        where: { id, status: CollectionStatus.POSTED },
        data: { status: CollectionStatus.REVERSED },
      });
      if (claimed.count === 0) throw new ConflictException('This collection is already reversed');

      await this.ledger.reverseInTx(tx, collection.ledgerEntryId, dto.reason, userId);
      await tx.receipt.updateMany({ where: { collectionId: id }, data: { isValid: false } });
      const bill = await recomputeBill(tx, collection.invoiceId);

      const credit = await tx.targetCreditLedger.findFirst({ where: { collectionId: id, transactionType: 'PAYMENT' } });
      if (credit) {
        await tx.targetCreditLedger.create({
          data: {
            salesOwnerId: credit.salesOwnerId,
            leadId: credit.leadId,
            studentId: credit.studentId,
            invoiceId: credit.invoiceId,
            collectionId: id,
            amount: credit.amount.neg(),
            currency: credit.currency,
            transactionType: 'PAYMENT_REVERSAL',
          },
        });
      }
      await this.audit.recordInTx(tx, {
        entityType: 'COLLECTION',
        entityId: id,
        action: 'COLLECTION_REVERSED',
        actorUserId: userId,
        reason: dto.reason,
        newValue: { billOutstanding: bill.outstanding.toFixed(2), billStatus: bill.status },
      });
      return { id, billOutstanding: bill.outstanding, billStatus: bill.status, invoiceId: bill.id };
    });
    await this.alerts.reversed(invoiceId, dto.reason, userId);
    return done;
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  /** A Mentor submits payments only while the student is theirs, even on a bill they made earlier. */
  private async assertStillMentor(bill: { studentId: string; sourceDepartment: BillSourceDepartment | null }, access: BillAccess) {
    if (bill.sourceDepartment !== BillSourceDepartment.ACADEMICS || access.readAll || access.readDepartments.includes(BillSourceDepartment.ACADEMICS)) return;
    const mine = await this.prisma.mentoringActivation.count({
      where: { studentId: bill.studentId, currentMentorUserId: access.userId, status: { not: 'CANCELLED' } },
    });
    if (mine === 0) throw new ForbiddenException('Only the student\'s Mentor or the Academic Head can submit a payment on this bill');
  }

  /**
   * Sales target credit follows verified money, not submissions. Money paid towards the registration fee
   * does not count. The credit keeps the bill's currency, because AED and INR have separate targets. Same rule as the old
   * payment flow, now driven by collections.
   */
  private async awardTargetCredit(
    tx: PrismaTxClient,
    bill: { id: string; studentId: string; currency: Currency; total: Prisma.Decimal; lineItems: Array<{ type: string; totalAmount: Prisma.Decimal }>; student: { leadId: string } },
    amountPaidAfter: Prisma.Decimal,
    collectionId: string,
  ) {
    const previous = (await tx.targetCreditLedger.aggregate({ where: { invoiceId: bill.id }, _sum: { amount: true } }))._sum.amount ?? new Prisma.Decimal(0);
    const regFees = bill.lineItems.filter((l) => l.type === 'REGISTRATION_FEE').reduce((sum, l) => sum.add(l.totalAmount), new Prisma.Decimal(0));
    const maxCredit = bill.total.sub(regFees);
    const eligible = Prisma.Decimal.min(Prisma.Decimal.max(amountPaidAfter.sub(regFees), 0), maxCredit);
    const toAward = eligible.sub(previous);
    if (toAward.lte(0)) return;

    const lead = await tx.lead.findUnique({ where: { id: bill.student.leadId }, select: { id: true, assignedToUserId: true } });
    if (!lead?.assignedToUserId) return;
    await tx.targetCreditLedger.create({
      data: {
        salesOwnerId: lead.assignedToUserId,
        leadId: lead.id,
        studentId: bill.studentId,
        invoiceId: bill.id,
        collectionId,
        amount: toAward,
        currency: bill.currency,
        transactionType: 'PAYMENT',
      },
    });
  }
}
