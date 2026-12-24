import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  Currency,
  ExpenseCategory,
  ExpenseDepartment,
  ExpenseSource,
  FinanceAccountStatus,
  LedgerSourceModule,
  OutgoingPaymentStatus,
  Prisma,
  VerificationStatus,
} from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { paginate } from '../../../common/pagination/paginate.util';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';
import { RbacService } from '../../../common/rbac/rbac.service';
import { businessToday } from '../business-day';
import { LedgerService } from '../cash-bank/ledger.service';
import { describeExpense, lockExpenseAmount, possibleDuplicate, similarExpenses } from '../duplicate.util';

import { CreateExpenseDto, ListExpensesQueryDto, PayExpenseDto, UpdateExpenseDto } from './dto/expenses.dto';
import { expensePaymentStatus, needsApproval } from './expense.util';

const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** A record handed over by another part of the system (payroll, tutor payments, marketing...). */
export interface ModuleExpenseInput {
  sourceModule: ExpenseSource;
  /** Id of the record in the source module. Together with sourceModule it makes the intake idempotent. */
  sourceReference: string;
  expenseDate: Date;
  department: ExpenseDepartment;
  category: ExpenseCategory;
  description: string;
  payeeName?: string;
  amount: Prisma.Decimal.Value;
  currency: Currency;
  evidenceUrl?: string;
  actorUserId: string;
}

interface Access {
  userId: string;
  readAll: boolean;
  canCreate: boolean;
  canSubmit: boolean;
}

/**
 * Expenses: recorded or received, verified by someone other than the person who recorded it, approved
 * above a limit, then paid (fully or in parts) from a chosen account. Payment status and amount paid come
 * from actual payments; every payment posts one MONEY_OUT entry to the ledger.
 */
@Injectable()
export class ExpenseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly rbac: RbacService,
  ) {}

  private async access(userId: string): Promise<Access> {
    const perms = await this.rbac.getPermissionsForUser(userId);
    return {
      userId,
      readAll: perms.has('finance.expense.read'),
      canCreate: perms.has('finance.expense.create'),
      canSubmit: perms.has('finance.expense.submit'),
    };
  }

  // ── Recording ───────────────────────────────────────────────────────────────

  async create(dto: CreateExpenseDto, userId: string) {
    const access = await this.access(userId);
    if (!access.canCreate && !access.canSubmit) throw new ForbiddenException('You cannot record expenses');

    // Finance records anything. A department can only submit its own spending.
    let sourceModule: ExpenseSource = ExpenseSource.FINANCE;
    if (!access.canCreate) {
      if (dto.department === ExpenseDepartment.MARKETING) sourceModule = ExpenseSource.MARKETING;
      else if (dto.department === ExpenseDepartment.ADMINISTRATION) sourceModule = ExpenseSource.ADMINISTRATION;
      else throw new ForbiddenException('You can only submit Marketing or Administration expenses');
    }

    const amount = this.positive(dto.amount);
    this.assertNotFuture(dto.expenseDate);

    return this.prisma.$transaction(async (tx) => {
      if (!dto.confirmDuplicate) {
        await lockExpenseAmount(tx, dto.currency, amount);
        const [alike] = await similarExpenses(tx, {
          amount,
          currency: dto.currency,
          expenseDate: new Date(dto.expenseDate),
          category: dto.category,
          description: dto.description,
          payeeName: dto.payeeName ?? null,
          evidenceUrl: dto.evidenceUrl ?? null,
        });
        if (alike) {
          // A department sees only its own expenses, so it is not told the details of someone else's.
          throw possibleDuplicate(
            this.canSee(alike, access)
              ? `${describeExpense(alike)} is already recorded. It looks like the same expense.`
              : 'An expense with the same amount and similar details is already recorded. Ask Finance if you are not sure.',
          );
        }
      }
      const businessId = await this.idGenerator.nextIdInTx(tx, 'EXP');
      const expense = await tx.expense.create({
        data: {
          businessId,
          expenseDate: new Date(dto.expenseDate),
          department: dto.department,
          category: dto.category,
          description: dto.description.trim(),
          payeeName: dto.payeeName?.trim() || null,
          amount,
          currency: dto.currency,
          sourceModule,
          evidenceUrl: dto.evidenceUrl?.trim() || null,
          createdBy: userId,
        },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'EXPENSE',
        entityId: expense.id,
        action: 'EXPENSE_RECORDED',
        actorUserId: userId,
        newValue: { businessId, amount: amount.toFixed(2), currency: dto.currency, category: dto.category, ...(dto.confirmDuplicate ? { confirmedNotDuplicate: true } : {}) },
      });
      return this.present(expense);
    });
  }

  /**
   * Intake from another module. Safe to call again with the same reference: it never creates a second
   * expense. If the source corrects an amount before Finance verified it, the expense is updated; after
   * verification a correction has to be handled by cancelling and re-issuing, so it is refused here.
   */
  async receiveFromModule(input: ModuleExpenseInput, tx?: PrismaTxClient, options: { autoVerifiedBy?: string; autoApprovedBy?: string } = {}) {
    const run = async (db: PrismaTxClient) => {
      const amount = this.positive(input.amount.toString());
      // A source module that has already been through Finance review (a finalized tutor statement, a
      // finalized payroll) arrives verified, but the verifier still cannot be the person who prepared it.
      if (options.autoVerifiedBy && options.autoVerifiedBy === input.actorUserId) {
        throw new ForbiddenException('The person who prepared this cannot also be the one who verifies it');
      }
      const existing = await db.expense.findUnique({
        where: { sourceModule_sourceReference: { sourceModule: input.sourceModule, sourceReference: input.sourceReference } },
      });
      if (!existing) {
        const businessId = await this.idGenerator.nextIdInTx(db, 'EXP');
        const created = await db.expense.create({
          data: {
            businessId,
            expenseDate: input.expenseDate,
            department: input.department,
            category: input.category,
            description: input.description,
            payeeName: input.payeeName ?? null,
            amount,
            currency: input.currency,
            sourceModule: input.sourceModule,
            sourceReference: input.sourceReference,
            evidenceUrl: input.evidenceUrl ?? null,
            createdBy: input.actorUserId,
            ...(options.autoVerifiedBy
              ? { verification: VerificationStatus.VERIFIED, verifiedBy: options.autoVerifiedBy, verifiedAt: new Date(), verificationNote: 'Verified with the source statement' }
              : {}),
            ...(options.autoVerifiedBy && options.autoApprovedBy ? { approvedBy: options.autoApprovedBy, approvedAt: new Date() } : {}),
          },
        });
        await this.audit.recordInTx(db, {
          entityType: 'EXPENSE',
          entityId: created.id,
          action: 'EXPENSE_RECEIVED',
          actorUserId: input.actorUserId,
          newValue: { businessId, source: input.sourceModule, reference: input.sourceReference, amount: amount.toFixed(2) },
        });
        return created;
      }
      if (existing.amount.equals(amount) && existing.currency === input.currency) return existing;
      if (existing.verification === VerificationStatus.PENDING_VERIFICATION || existing.verification === VerificationStatus.RETURNED) {
        return db.expense.update({
          where: { id: existing.id },
          data: { amount, currency: input.currency, description: input.description, expenseDate: input.expenseDate, verification: VerificationStatus.PENDING_VERIFICATION },
        });
      }
      throw new ConflictException(`${existing.businessId} was already ${existing.verification.toLowerCase()}. Cancel it in Finance before sending a corrected amount.`);
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  /** The person who recorded it (or Finance) can fix an expense that is still waiting or was sent back. */
  async update(id: string, dto: UpdateExpenseDto, userId: string) {
    const access = await this.access(userId);
    return this.prisma.$transaction(async (tx) => {
      const expense = await tx.expense.findUnique({ where: { id } });
      if (!expense || !this.canSee(expense, access)) throw new NotFoundException('Expense not found');
      if (expense.sourceReference) throw new BadRequestException('This expense came from another module. Correct it there.');
      if (expense.createdBy !== userId && !access.canCreate) throw new ForbiddenException('Only the person who recorded this can change it');
      if (expense.verification !== VerificationStatus.PENDING_VERIFICATION && expense.verification !== VerificationStatus.RETURNED) {
        throw new BadRequestException('Only expenses that are waiting or were sent back can be changed');
      }
      if (dto.expenseDate) this.assertNotFuture(dto.expenseDate);
      const amount = dto.amount ? this.positive(dto.amount) : expense.amount;

      const updated = await tx.expense.update({
        where: { id },
        data: {
          expenseDate: dto.expenseDate ? new Date(dto.expenseDate) : undefined,
          department: dto.department,
          category: dto.category,
          description: dto.description?.trim(),
          payeeName: dto.payeeName === undefined ? undefined : dto.payeeName.trim() || null,
          amount,
          evidenceUrl: dto.evidenceUrl === undefined ? undefined : dto.evidenceUrl.trim() || null,
          verification: VerificationStatus.PENDING_VERIFICATION,
          verificationNote: null,
        },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'EXPENSE',
        entityId: id,
        action: 'EXPENSE_EDITED',
        actorUserId: userId,
        oldValue: { amount: expense.amount.toFixed(2), category: expense.category },
        newValue: { amount: amount.toFixed(2), category: updated.category },
      });
      return this.present(updated);
    });
  }

  // ── Review ──────────────────────────────────────────────────────────────────

  async verify(id: string, note: string | undefined, userId: string) {
    return this.review(id, VerificationStatus.VERIFIED, note, userId, 'EXPENSE_VERIFIED');
  }

  async returnToSubmitter(id: string, note: string, userId: string) {
    return this.review(id, VerificationStatus.RETURNED, note, userId, 'EXPENSE_RETURNED');
  }

  async reject(id: string, note: string, userId: string) {
    return this.review(id, VerificationStatus.REJECTED, note, userId, 'EXPENSE_REJECTED');
  }

  private async review(id: string, to: VerificationStatus, note: string | undefined, userId: string, action: string) {
    const preview = await this.prisma.expense.findUnique({ where: { id }, select: { createdBy: true } });
    if (!preview) throw new NotFoundException('Expense not found');
    if (to === VerificationStatus.VERIFIED && preview.createdBy === userId) {
      throw new ForbiddenException('You cannot verify an expense you recorded yourself');
    }
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.expense.updateMany({
        where: { id, verification: VerificationStatus.PENDING_VERIFICATION },
        data: { verification: to, verificationNote: note ?? null, verifiedBy: userId, verifiedAt: new Date() },
      });
      if (claimed.count === 0) throw new ConflictException('This expense was already reviewed');
      await this.audit.recordInTx(tx, { entityType: 'EXPENSE', entityId: id, action, actorUserId: userId, reason: note });
      return this.present(await tx.expense.findUniqueOrThrow({ where: { id } }));
    });
  }

  /** Large expenses need a second person (a manager) before they can be paid. */
  async approve(id: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const expense = await tx.expense.findUnique({ where: { id } });
      if (!expense) throw new NotFoundException('Expense not found');
      if (expense.verification !== VerificationStatus.VERIFIED || expense.cancelledAt) {
        throw new ConflictException('Only verified expenses can be approved');
      }
      if (expense.approvedBy) throw new ConflictException('This expense is already approved');
      if (!needsApproval(expense)) throw new BadRequestException('This expense is under the approval limit');
      if (expense.createdBy === userId || expense.verifiedBy === userId) {
        throw new ForbiddenException('Approval has to come from someone who did not record or verify this expense');
      }
      const updated = await tx.expense.update({ where: { id }, data: { approvedBy: userId, approvedAt: new Date() } });
      await this.audit.recordInTx(tx, { entityType: 'EXPENSE', entityId: id, action: 'EXPENSE_APPROVED', actorUserId: userId });
      return this.present(updated);
    });
  }

  async cancel(id: string, reason: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "expenses" WHERE "id" = ${id} FOR UPDATE`;
      const expense = await tx.expense.findUnique({ where: { id } });
      if (!expense) throw new NotFoundException('Expense not found');
      if (expense.cancelledAt) throw new ConflictException('This expense is already cancelled');
      if (expense.verification !== VerificationStatus.VERIFIED) throw new BadRequestException('Only verified expenses are cancelled; reject the others');
      if (expense.amountPaid.gt(0)) throw new BadRequestException('Reverse the payments first');
      const updated = await tx.expense.update({ where: { id }, data: { cancelledAt: new Date(), cancelReason: reason } });
      await this.audit.recordInTx(tx, { entityType: 'EXPENSE', entityId: id, action: 'EXPENSE_CANCELLED', actorUserId: userId, reason });
      return this.present(updated);
    });
  }

  // ── Paying ──────────────────────────────────────────────────────────────────

  /** Pays part or all of a verified expense and posts the money out of the chosen account. */
  async pay(id: string, dto: PayExpenseDto, userId: string) {
    const amount = this.positive(dto.amount);
    this.assertNotFuture(dto.paidAt);

    // A retry with the same key must return the first payment, not pay twice.
    const earlier = await this.prisma.ledgerEntry.findUnique({ where: { idempotencyKey: `expense-payment:${dto.idempotencyKey}` } });
    if (earlier) {
      const payment = await this.prisma.expensePayment.findUnique({ where: { ledgerEntryId: earlier.id } });
      if (!payment || payment.expenseId !== id || !payment.amount.equals(amount)) {
        throw new ConflictException('This key was already used for a different payment');
      }
      return payment;
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "expenses" WHERE "id" = ${id} FOR UPDATE`;
      const expense = await tx.expense.findUnique({ where: { id } });
      if (!expense) throw new NotFoundException('Expense not found');
      if (expense.cancelledAt) throw new BadRequestException('This expense is cancelled');
      if (expense.verification !== VerificationStatus.VERIFIED) throw new BadRequestException('Only verified expenses can be paid');
      if (needsApproval(expense)) throw new BadRequestException('This expense needs a manager approval before it can be paid');

      const remaining = expense.amount.sub(expense.amountPaid);
      if (amount.gt(remaining)) throw new BadRequestException(`Only ${remaining.toFixed(2)} is still unpaid on this expense`);

      const account = await tx.financeAccount.findUnique({ where: { id: dto.accountId } });
      if (!account) throw new NotFoundException('Account not found');
      if (account.status !== FinanceAccountStatus.ACTIVE) throw new BadRequestException('That account is closed');
      if (account.currency !== expense.currency) throw new BadRequestException(`This expense is in ${expense.currency}; pay from a ${expense.currency} account`);
      if (startOfDay(new Date(dto.paidAt)) < account.openingBalanceDate) {
        throw new BadRequestException('The payment date is before this account was opened in the system');
      }

      const entry = await this.ledger.postInTx(tx, {
        accountId: account.id,
        direction: 'MONEY_OUT',
        amount,
        entryDate: await this.ledger.firstOpenDate(tx, [account.id], new Date(dto.paidAt)),
        description: `${expense.businessId}: ${expense.description}`.slice(0, 300),
        sourceModule: LedgerSourceModule.EXPENSE,
        sourceRecordType: 'EXPENSE',
        sourceRecordId: expense.id,
        category: expense.category,
        paymentMethod: dto.method,
        bankReference: dto.reference,
        evidenceRef: expense.evidenceUrl ?? undefined,
        idempotencyKey: `expense-payment:${dto.idempotencyKey}`,
        actorUserId: userId,
      });

      const payment = await tx.expensePayment.create({
        data: {
          businessId: await this.idGenerator.nextIdInTx(tx, 'EPY'),
          expenseId: expense.id,
          accountId: account.id,
          ledgerEntryId: entry.id,
          amount,
          currency: expense.currency,
          paidAt: new Date(dto.paidAt),
          method: dto.method.trim(),
          reference: dto.reference?.trim() || null,
          createdBy: userId,
        },
      });
      await this.recomputePaid(tx, expense.id);
      await this.audit.recordInTx(tx, {
        entityType: 'EXPENSE',
        entityId: expense.id,
        action: 'EXPENSE_PAID',
        actorUserId: userId,
        newValue: { payment: payment.businessId, amount: amount.toFixed(2), account: account.businessId },
      });
      return payment;
    });
  }

  async reversePayment(paymentId: string, reason: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.expensePayment.findUnique({ where: { id: paymentId } });
      if (!payment) throw new NotFoundException('Payment not found');
      await tx.$queryRaw`SELECT "id" FROM "expenses" WHERE "id" = ${payment.expenseId} FOR UPDATE`;

      const claimed = await tx.expensePayment.updateMany({
        where: { id: paymentId, status: OutgoingPaymentStatus.POSTED },
        data: { status: OutgoingPaymentStatus.REVERSED, reversedBy: userId, reversedAt: new Date(), reverseReason: reason },
      });
      if (claimed.count === 0) throw new ConflictException('This payment is already reversed');

      await this.ledger.reverseInTx(tx, payment.ledgerEntryId, reason, userId);
      const expense = await this.recomputePaid(tx, payment.expenseId);
      await this.audit.recordInTx(tx, {
        entityType: 'EXPENSE',
        entityId: payment.expenseId,
        action: 'EXPENSE_PAYMENT_REVERSED',
        actorUserId: userId,
        reason,
        newValue: { payment: payment.businessId, amountPaid: expense.amountPaid.toFixed(2) },
      });
      return { id: paymentId, expenseId: payment.expenseId, amountPaid: expense.amountPaid };
    });
  }

  private async recomputePaid(tx: PrismaTxClient, expenseId: string) {
    const paid = await tx.expensePayment.aggregate({ where: { expenseId, status: OutgoingPaymentStatus.POSTED }, _sum: { amount: true } });
    return tx.expense.update({ where: { id: expenseId }, data: { amountPaid: paid._sum.amount ?? new Prisma.Decimal(0) } });
  }

  // ── Reading ─────────────────────────────────────────────────────────────────

  async list(query: ListExpensesQueryDto, userId: string) {
    const access = await this.access(userId);
    if (!access.readAll && !access.canSubmit && !access.canCreate) throw new ForbiddenException('You cannot see expenses');

    const and: Prisma.ExpenseWhereInput[] = [access.readAll ? {} : { createdBy: userId }];
    if (query.from || query.to) and.push({ expenseDate: { ...(query.from ? { gte: new Date(query.from) } : {}), ...(query.to ? { lte: new Date(query.to) } : {}) } });
    if (query.department) and.push({ department: query.department });
    if (query.category) and.push({ category: query.category });
    if (query.source) and.push({ sourceModule: query.source });
    if (query.verification) and.push({ verification: query.verification });
    if (query.search?.trim()) {
      const q = query.search.trim();
      and.push({ OR: [{ businessId: { contains: q, mode: 'insensitive' } }, { description: { contains: q, mode: 'insensitive' } }, { payeeName: { contains: q, mode: 'insensitive' } }] });
    }
    switch (query.paymentStatus) {
      case 'CANCELLED':
        and.push({ cancelledAt: { not: null } });
        break;
      case 'UNPAID':
        and.push({ cancelledAt: null, amountPaid: 0 });
        break;
      case 'PAID': {
        // Compares two columns, which a plain filter cannot express, so find the ids directly.
        const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "expenses" WHERE "cancelled_at" IS NULL AND "amount_paid" >= "amount"`;
        and.push({ id: { in: rows.map((r) => r.id) } });
        break;
      }
      case 'PARTIALLY_PAID': {
        const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "expenses" WHERE "cancelled_at" IS NULL AND "amount_paid" > 0 AND "amount_paid" < "amount"`;
        and.push({ id: { in: rows.map((r) => r.id) } });
        break;
      }
      default:
        break;
    }

    const page = await paginate(this.prisma.expense as never, {
      where: { AND: and },
      orderBy: [{ expenseDate: 'desc' }, { id: 'desc' }],
      limit: query.limit,
      cursor: query.cursor,
    });
    return { ...page, data: (page.data as unknown as Array<Prisma.ExpenseGetPayload<object>>).map((e) => this.present(e)) };
  }

  async get(id: string, userId: string) {
    const access = await this.access(userId);
    const expense = await this.prisma.expense.findUnique({ where: { id }, include: { payments: { orderBy: { createdAt: 'asc' } } } });
    if (!expense || !this.canSee(expense, access)) throw new NotFoundException('Expense not found');
    const account = await this.prisma.financeAccount.findMany({ where: { id: { in: expense.payments.map((p) => p.accountId) } }, select: { id: true, name: true } });
    const names = new Map(account.map((a) => [a.id, a.name]));
    // Shown while money can still go out, so whoever verifies or pays it looks at the other one first.
    const open = !expense.cancelledAt && expense.verification !== VerificationStatus.REJECTED && expense.amountPaid.lt(expense.amount);
    const similar = open ? (await similarExpenses(this.prisma, expense)).filter((e) => this.canSee(e, access)) : [];
    return {
      ...this.present(expense),
      similar: similar.slice(0, 5).map((e) => ({ id: e.id, label: describeExpense(e) })),
      payments: expense.payments.map((p) => ({ ...p, accountName: names.get(p.accountId) ?? null })),
    };
  }

  /** What Finance needs to act on, per currency. */
  async summary(userId: string) {
    const access = await this.access(userId);
    if (!access.readAll) throw new ForbiddenException('You cannot see expenses');
    const open = await this.prisma.expense.findMany({
      where: { cancelledAt: null, verification: { in: [VerificationStatus.PENDING_VERIFICATION, VerificationStatus.VERIFIED] } },
    });
    const bizToday = businessToday();
    const monthStart = new Date(Date.UTC(bizToday.getUTCFullYear(), bizToday.getUTCMonth(), 1));
    const paidThisMonth = await this.prisma.expensePayment.groupBy({
      by: ['currency'],
      where: { status: OutgoingPaymentStatus.POSTED, paidAt: { gte: monthStart } },
      _sum: { amount: true },
    });

    const byCurrency = new Map<Currency, { pendingCount: number; pendingAmount: Prisma.Decimal; approvalCount: number; toPay: Prisma.Decimal }>();
    for (const e of open) {
      const t = byCurrency.get(e.currency) ?? { pendingCount: 0, pendingAmount: new Prisma.Decimal(0), approvalCount: 0, toPay: new Prisma.Decimal(0) };
      if (e.verification === VerificationStatus.PENDING_VERIFICATION) {
        t.pendingCount++;
        t.pendingAmount = t.pendingAmount.add(e.amount);
      } else if (needsApproval(e)) {
        t.approvalCount++;
      } else {
        t.toPay = t.toPay.add(e.amount.sub(e.amountPaid));
      }
      byCurrency.set(e.currency, t);
    }
    const paid = new Map(paidThisMonth.map((p) => [p.currency, p._sum.amount ?? new Prisma.Decimal(0)]));
    const currencies = new Set<Currency>([...byCurrency.keys(), ...paid.keys()]);
    return [...currencies].map((currency) => {
      const t = byCurrency.get(currency);
      return {
        currency,
        awaitingVerification: { count: t?.pendingCount ?? 0, amount: (t?.pendingAmount ?? new Prisma.Decimal(0)).toFixed(2) },
        awaitingApproval: { count: t?.approvalCount ?? 0 },
        readyToPay: (t?.toPay ?? new Prisma.Decimal(0)).toFixed(2),
        paidThisMonth: (paid.get(currency) ?? new Prisma.Decimal(0)).toFixed(2),
      };
    });
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  private canSee(e: { createdBy: string }, a: Access) {
    return a.readAll || e.createdBy === a.userId;
  }

  present(e: Prisma.ExpenseGetPayload<object>) {
    return {
      ...e,
      paymentStatus: expensePaymentStatus(e),
      remaining: e.amount.sub(e.amountPaid).toFixed(2),
      requiresApproval: e.verification === VerificationStatus.VERIFIED && !e.cancelledAt && needsApproval(e),
    };
  }

  private positive(text: string) {
    const value = new Prisma.Decimal(text);
    if (!value.isFinite() || value.lte(0)) throw new BadRequestException('Amount must be greater than zero');
    return value;
  }

  private assertNotFuture(date: string) {
    if (startOfDay(new Date(date)) > businessToday()) throw new BadRequestException('The date cannot be in the future');
  }
}
