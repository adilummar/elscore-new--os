import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  AdvanceStatus,
  Currency,
  EmploymentStatus,
  ExpenseCategory,
  ExpenseDepartment,
  ExpenseSource,
  FinanceAccountStatus,
  LedgerSourceModule,
  PayrollItemKind,
  FinancePayrollRunStatus,
  PayrollRunStatus,
  Prisma,
} from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';
import { EmployeeAttendanceService } from '../../attendance/employee-attendance.service';
import { monthBounds } from '../../payroll/payroll-finance';
import { businessToday } from '../business-day';
import { LedgerService } from '../cash-bank/ledger.service';
import { ExpenseService } from '../expenses/expense.service';
import { expensePaymentStatus, needsApproval } from '../expenses/expense.util';
import { monthRange } from '../tutor-payments/tutor-payments.util';

import {
  AddItemDto,
  ListAdvancesQueryDto,
  ListPayrollRecordsQueryDto,
  ListRunsQueryDto,
  PayAdvanceDto,
  RequestAdvanceDto,
  SetSalaryTermsDto,
} from './dto/payroll.dto';

const ZERO = new Prisma.Decimal(0);
const OPEN: FinancePayrollRunStatus[] = [FinancePayrollRunStatus.PREPARING, FinancePayrollRunStatus.PENDING_REVIEW, FinancePayrollRunStatus.RETURNED];

/**
 * Who approves variable pay (additions) for an employee of each department (client document Module 8:
 * "verified by the Department Head", owner decision 2026-12-22). The CEO approves for any department,
 * including Admin and a Head's own variable pay. (The Co-Founder role is read-only, so it does not approve.)
 */
export const DEPARTMENT_HEAD_ROLES: Record<string, string[]> = {
  SALES: ['SALES_HEAD'],
  MARKETING: ['MARKETING_HEAD'],
  ACADEMICS: ['ACADEMIC_HEAD'],
  MENTORING: ['MENTORING_HEAD'],
  FINANCE: ['FINANCE_HEAD'],
  HR: ['HR_MANAGER'],
};
export const ANY_DEPARTMENT_APPROVERS = ['CEO'];

/** Attendance for the payroll month, shown to HR and Finance only: it changes no amount (owner decision 2026-12-22). */
export interface PayrollAttendance {
  workingDays: number;
  presentDays: number;
  lateDays: number;
  leaveDays: number;
  unpaidLeaveDays: number;
  absentDays: number;
  unmarkedDays: number;
}
const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** Pure: what an entry comes to. Advance recovery is trimmed first if the month's pay cannot cover it. */
export function entryTotals(input: {
  baseSalary: Prisma.Decimal;
  allowances: Prisma.Decimal;
  recurringDeductions: Prisma.Decimal;
  additions: Prisma.Decimal;
  oneOffDeductions: Prisma.Decimal;
  advanceRecovery: Prisma.Decimal;
}) {
  const deductions = input.recurringDeductions.add(input.oneOffDeductions);
  const available = input.baseSalary.add(input.allowances).add(input.additions).sub(deductions);
  if (available.lt(0)) throw new BadRequestException('Deductions are more than the pay for the month');
  const advanceRecovery = Prisma.Decimal.min(input.advanceRecovery, available);
  return { deductions, available, advanceRecovery, netPay: available.sub(advanceRecovery) };
}

/**
 * Employee payroll (first version). HR owns salary terms and the one-off inputs; Finance reviews and
 * finalizes. Finalizing hands one verified, approved expense per employee to Expenses for the net pay, so
 * paying (in full or in parts) is the same single path as every other outgoing payment. A salary advance is
 * paid out early, is not a salary expense, and is taken back through later payroll.
 */
@Injectable()
export class PayrollService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly expenses: ExpenseService,
    private readonly attendance: EmployeeAttendanceService,
  ) {}

  // ── Salary terms (HR) ───────────────────────────────────────────────────────

  async setTerms(employeeId: string, dto: SetSalaryTermsDto, userId: string) {
    const employee = await this.prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, firstName: true, lastName: true } });
    if (!employee) throw new NotFoundException('Employee not found');
    const base = new Prisma.Decimal(dto.baseSalary);
    if (base.lte(0)) throw new BadRequestException('Base salary must be greater than zero');
    const allowances = new Prisma.Decimal(dto.allowances ?? 0);
    const recurring = new Prisma.Decimal(dto.recurringDeductions ?? 0);
    if (recurring.gt(base.add(allowances))) throw new BadRequestException('Recurring deductions are more than the salary');

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.employeeSalaryTerms.create({
        data: { employeeId, currency: dto.currency, baseSalary: base, allowances, recurringDeductions: recurring, effectiveFrom: new Date(dto.effectiveFrom), note: dto.note?.trim() || null, createdBy: userId },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'EMPLOYEE_SALARY_TERMS',
        entityId: row.id,
        action: 'SALARY_TERMS_SET',
        actorUserId: userId,
        newValue: { employee: `${employee.firstName} ${employee.lastName}`, base: base.toFixed(2), currency: dto.currency, effectiveFrom: dto.effectiveFrom },
      });
      return row;
    });
  }

  /** Every active employee with the salary terms that apply today (or none yet). */
  async listEmployees(search?: string) {
    const q = search?.trim();
    const employees = await this.prisma.employee.findMany({
      where: {
        employmentStatus: EmploymentStatus.ACTIVE,
        ...(q ? { OR: [{ firstName: { contains: q, mode: 'insensitive' } }, { lastName: { contains: q, mode: 'insensitive' } }, { businessId: { contains: q, mode: 'insensitive' } }] } : {}),
      },
      orderBy: { firstName: 'asc' },
      take: 200,
      include: { salaryTerms: { orderBy: { effectiveFrom: 'desc' } }, department: { select: { name: true } } },
    });
    const today = businessToday();
    return employees.map((e) => {
      const current = e.salaryTerms.find((t) => t.effectiveFrom <= today) ?? null;
      const upcoming = e.salaryTerms.filter((t) => t.effectiveFrom > today).sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime())[0] ?? null;
      const fmt = (t: (typeof e.salaryTerms)[number] | null) =>
        t ? { currency: t.currency, baseSalary: t.baseSalary.toFixed(2), allowances: t.allowances.toFixed(2), recurringDeductions: t.recurringDeductions.toFixed(2), effectiveFrom: t.effectiveFrom } : null;
      return { id: e.id, businessId: e.businessId, name: `${e.firstName} ${e.lastName}`.trim(), department: e.department.name, current: fmt(current), upcoming: fmt(upcoming) };
    });
  }

  // ── Advances ────────────────────────────────────────────────────────────────

  async requestAdvance(dto: RequestAdvanceDto, userId: string) {
    const amount = new Prisma.Decimal(dto.amount);
    if (amount.lte(0)) throw new BadRequestException('Amount must be greater than zero');
    const employee = await this.prisma.employee.findUnique({ where: { id: dto.employeeId }, select: { id: true, employmentStatus: true } });
    if (!employee || employee.employmentStatus !== EmploymentStatus.ACTIVE) throw new NotFoundException('Active employee not found');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.salaryAdvance.create({
        data: { businessId: await this.idGenerator.nextIdInTx(tx, 'ADV'), employeeId: dto.employeeId, amount, currency: dto.currency, reason: dto.reason.trim(), requestedBy: userId },
      });
      await this.audit.recordInTx(tx, { entityType: 'SALARY_ADVANCE', entityId: row.id, action: 'ADVANCE_REQUESTED', actorUserId: userId, newValue: { amount: amount.toFixed(2), currency: dto.currency } });
      return row;
    });
  }

  /** Approval has to come from someone other than the requester. */
  async decideAdvance(id: string, approve: boolean, note: string | undefined, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const advance = await tx.salaryAdvance.findUnique({ where: { id } });
      if (!advance) throw new NotFoundException('Advance not found');
      if (advance.requestedBy === userId) throw new ForbiddenException('You requested this advance, so someone else has to decide it');
      const claimed = await tx.salaryAdvance.updateMany({
        where: { id, status: AdvanceStatus.REQUESTED },
        data: { status: approve ? AdvanceStatus.APPROVED : AdvanceStatus.REJECTED, approvedBy: userId, approvedAt: new Date(), decisionNote: note ?? null },
      });
      if (claimed.count === 0) throw new ConflictException('This advance was already decided');
      await this.audit.recordInTx(tx, { entityType: 'SALARY_ADVANCE', entityId: id, action: approve ? 'ADVANCE_APPROVED' : 'ADVANCE_REJECTED', actorUserId: userId, reason: note });
      return tx.salaryAdvance.findUniqueOrThrow({ where: { id } });
    });
  }

  /** Finance pays an approved advance from an account. It is money out, but not a salary expense. */
  async payAdvance(id: string, dto: PayAdvanceDto, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const advance = await tx.salaryAdvance.findUnique({ where: { id }, include: { employee: { select: { firstName: true, lastName: true } } } });
      if (!advance) throw new NotFoundException('Advance not found');
      if (advance.status !== AdvanceStatus.APPROVED) throw new ConflictException('Only approved advances can be paid');
      const account = await tx.financeAccount.findUnique({ where: { id: dto.accountId } });
      if (!account) throw new NotFoundException('Account not found');
      if (account.status !== FinanceAccountStatus.ACTIVE) throw new BadRequestException('That account is closed');
      if (account.currency !== advance.currency) throw new BadRequestException(`This advance is in ${advance.currency}; pay from a ${advance.currency} account`);

      const paidAt = new Date(dto.paidAt);
      if (startOfDay(paidAt) > businessToday()) throw new BadRequestException('The payment date cannot be in the future');
      const entry = await this.ledger.postInTx(tx, {
        accountId: account.id,
        direction: 'MONEY_OUT',
        amount: advance.amount,
        entryDate: await this.ledger.firstOpenDate(tx, [account.id], paidAt),
        description: `Salary advance ${advance.businessId}: ${advance.employee.firstName} ${advance.employee.lastName}`,
        sourceModule: LedgerSourceModule.SALARY_ADVANCE,
        sourceRecordType: 'SALARY_ADVANCE',
        sourceRecordId: advance.id,
        category: 'SALARY_ADVANCE',
        idempotencyKey: `advance:${dto.idempotencyKey}`,
        actorUserId: userId,
      });
      const claimed = await tx.salaryAdvance.updateMany({
        where: { id, status: AdvanceStatus.APPROVED },
        data: { status: AdvanceStatus.PAID, paidBy: userId, paidAt, accountId: account.id, ledgerEntryId: entry.id, paymentMethod: dto.method?.trim() || null, paymentReference: dto.reference?.trim() || null },
      });
      if (claimed.count === 0) throw new ConflictException('This advance was already paid');
      await this.audit.recordInTx(tx, { entityType: 'SALARY_ADVANCE', entityId: id, action: 'ADVANCE_PAID', actorUserId: userId, newValue: { account: account.businessId, amount: advance.amount.toFixed(2) } });
      return tx.salaryAdvance.findUniqueOrThrow({ where: { id } });
    });
  }

  async listAdvances(query: ListAdvancesQueryDto) {
    const rows = await this.prisma.salaryAdvance.findMany({
      where: query.status ? { status: query.status } : {},
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { employee: { select: { firstName: true, lastName: true, businessId: true } } },
    });
    return rows.map((a) => ({
      id: a.id,
      businessId: a.businessId,
      employeeId: a.employeeId,
      employeeName: `${a.employee.firstName} ${a.employee.lastName}`.trim(),
      amount: a.amount.toFixed(2),
      currency: a.currency,
      reason: a.reason,
      status: a.status,
      recovered: a.recovered.toFixed(2),
      outstanding: a.status === AdvanceStatus.PAID ? a.amount.sub(a.recovered).toFixed(2) : '0.00',
      requestedBy: a.requestedBy,
      decisionNote: a.decisionNote,
      createdAt: a.createdAt,
      paidAt: a.paidAt,
      paymentMethod: a.paymentMethod,
      paymentReference: a.paymentReference,
    }));
  }

  private async outstandingAdvance(db: PrismaService | PrismaTxClient, employeeId: string, currency: Currency) {
    const advances = await db.salaryAdvance.findMany({ where: { employeeId, currency, status: AdvanceStatus.PAID } });
    return advances.reduce((s, a) => s.add(a.amount.sub(a.recovered)), ZERO);
  }

  // ── Runs ────────────────────────────────────────────────────────────────────

  /** Builds the month's entries from each active employee's current salary terms. */
  /**
   * Employees whose salary for this month is in a live run of the older employee payroll module (Settings → Payroll).
   * That module now sends salaries to Finance too, so the same month must never be paid from both.
   */
  private async onOlderPayroll(tx: PrismaTxClient, period: string, employeeIds?: string[]) {
    const { first, last } = monthBounds(period);
    return tx.employeePayrollItem.findMany({
      where: {
        payrollRun: { status: { in: [PayrollRunStatus.DRAFT, PayrollRunStatus.FINALIZED] }, periodStart: { lte: last }, periodEnd: { gte: first } },
        ...(employeeIds ? { employeeId: { in: employeeIds } } : {}),
      },
      select: { employeeId: true, payrollRun: { select: { businessId: true } }, employee: { select: { businessId: true, firstName: true, lastName: true } } },
    });
  }

  async prepare(period: string, userId: string) {
    const { end } = monthRange(period);
    return this.prisma.$transaction(async (tx) => {
      const live = await tx.payrollRun.findFirst({ where: { period, status: { not: FinancePayrollRunStatus.CANCELLED } } });
      if (live) throw new ConflictException(`A payroll run for ${period} already exists (${live.businessId}). Open it or cancel it first.`);

      const withTerms = await tx.employee.findMany({
        where: { employmentStatus: EmploymentStatus.ACTIVE, salaryTerms: { some: { effectiveFrom: { lt: end } } } },
        include: { salaryTerms: { where: { effectiveFrom: { lt: end } }, orderBy: { effectiveFrom: 'desc' }, take: 1 } },
      });
      if (withTerms.length === 0) throw new BadRequestException('No employee has salary terms for this month yet. HR sets them under Salary terms.');
      // Anyone already in an older payroll run for this month is paid there, so they are left out here.
      const elsewhere = new Set((await this.onOlderPayroll(tx, period)).map((i) => i.employeeId));
      const employees = withTerms.filter((e) => !elsewhere.has(e.id));
      if (employees.length === 0) throw new BadRequestException('Every employee with salary terms is already in an older payroll run (Settings → Payroll) for this month.');

      const run = await tx.payrollRun.create({ data: { businessId: await this.idGenerator.nextIdInTx(tx, 'PRN'), period, preparedBy: userId, status: FinancePayrollRunStatus.PREPARING } });
      for (const e of employees) {
        const terms = e.salaryTerms[0];
        const outstanding = await this.outstandingAdvance(tx, e.id, terms.currency);
        const totals = entryTotals({
          baseSalary: terms.baseSalary,
          allowances: terms.allowances,
          recurringDeductions: terms.recurringDeductions,
          additions: ZERO,
          oneOffDeductions: ZERO,
          advanceRecovery: outstanding,
        });
        await tx.payrollEntry.create({
          data: {
            runId: run.id,
            employeeId: e.id,
            currency: terms.currency,
            baseSalary: terms.baseSalary,
            allowances: terms.allowances,
            recurringDeductions: terms.recurringDeductions,
            deductions: totals.deductions,
            advanceRecovery: totals.advanceRecovery,
            netPay: totals.netPay,
          },
        });
      }
      await this.audit.recordInTx(tx, { entityType: 'PAYROLL_RUN', entityId: run.id, action: 'PAYROLL_PREPARED', actorUserId: userId, newValue: { period, employees: employees.length } });
      return this.getRun(run.id, tx);
    });
  }

  private async openEntry(tx: PrismaTxClient, entryId: string) {
    const entry = await tx.payrollEntry.findUnique({ where: { id: entryId }, include: { run: true } });
    if (!entry) throw new NotFoundException('Payroll entry not found');
    if (!OPEN.includes(entry.run.status)) throw new ConflictException('This payroll run is already finalized or cancelled');
    return entry;
  }

  private async recompute(tx: PrismaTxClient, entryId: string, recoveryOverride?: Prisma.Decimal) {
    const entry = await tx.payrollEntry.findUniqueOrThrow({ where: { id: entryId } });
    const items = await tx.payrollEntryItem.findMany({ where: { entryId, active: true } });
    const sum = (kind: PayrollItemKind) => items.filter((i) => i.kind === kind).reduce((s, i) => s.add(i.amount), ZERO);
    const totals = entryTotals({
      baseSalary: entry.baseSalary,
      allowances: entry.allowances,
      recurringDeductions: entry.recurringDeductions,
      additions: sum(PayrollItemKind.ADDITION),
      oneOffDeductions: sum(PayrollItemKind.DEDUCTION),
      advanceRecovery: recoveryOverride ?? entry.advanceRecovery,
    });
    await tx.payrollEntry.update({
      where: { id: entryId },
      data: { additions: sum(PayrollItemKind.ADDITION), deductions: totals.deductions, advanceRecovery: totals.advanceRecovery, netPay: totals.netPay },
    });
  }

  /** A one-off incentive, overtime or deduction, with its reason. */
  async addItem(entryId: string, dto: AddItemDto, userId: string) {
    const amount = new Prisma.Decimal(dto.amount);
    if (amount.lte(0)) throw new BadRequestException('Amount must be greater than zero');
    await this.prisma.$transaction(async (tx) => {
      await this.openEntry(tx, entryId);
      await tx.payrollEntryItem.create({ data: { entryId, kind: dto.kind, label: dto.label.trim(), amount, createdBy: userId } });
      await this.recompute(tx, entryId);
      await this.audit.recordInTx(tx, { entityType: 'PAYROLL_ENTRY', entityId: entryId, action: 'PAYROLL_ITEM_ADDED', actorUserId: userId, newValue: { kind: dto.kind, label: dto.label, amount: amount.toFixed(2) } });
    });
    return this.entryRow(entryId);
  }

  async removeItem(itemId: string, userId: string) {
    const item = await this.prisma.payrollEntryItem.findUnique({ where: { id: itemId } });
    if (!item || !item.active) throw new NotFoundException('Item not found');
    await this.prisma.$transaction(async (tx) => {
      await this.openEntry(tx, item.entryId);
      await tx.payrollEntryItem.update({ where: { id: itemId }, data: { active: false } });
      await this.recompute(tx, item.entryId);
      await this.audit.recordInTx(tx, { entityType: 'PAYROLL_ENTRY', entityId: item.entryId, action: 'PAYROLL_ITEM_REMOVED', actorUserId: userId, newValue: { label: item.label } });
    });
    return this.entryRow(item.entryId);
  }

  /** How much of an employee's open advance to take back this month. */
  async setRecovery(entryId: string, amountText: string, userId: string) {
    const amount = new Prisma.Decimal(amountText);
    await this.prisma.$transaction(async (tx) => {
      const entry = await this.openEntry(tx, entryId);
      const outstanding = await this.outstandingAdvance(tx, entry.employeeId, entry.currency);
      if (amount.gt(outstanding)) throw new BadRequestException(`Only ${outstanding.toFixed(2)} of advance is still open for this employee`);
      await this.recompute(tx, entryId, amount);
      const after = await tx.payrollEntry.findUniqueOrThrow({ where: { id: entryId } });
      if (after.advanceRecovery.lt(amount)) throw new BadRequestException('The pay for the month cannot cover that much recovery');
      await this.audit.recordInTx(tx, { entityType: 'PAYROLL_ENTRY', entityId: entryId, action: 'ADVANCE_RECOVERY_SET', actorUserId: userId, newValue: { amount: amount.toFixed(2) } });
    });
    return this.entryRow(entryId);
  }

  async returnRun(id: string, note: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.payrollRun.updateMany({ where: { id, status: FinancePayrollRunStatus.PENDING_REVIEW }, data: { status: FinancePayrollRunStatus.RETURNED, reviewNote: note } });
      if (claimed.count === 0) throw new ConflictException('Only runs waiting for review can be sent back');
      await this.audit.recordInTx(tx, { entityType: 'PAYROLL_RUN', entityId: id, action: 'PAYROLL_RETURNED', actorUserId: userId, reason: note });
    });
    return this.getRun(id);
  }

  /** HR sends a run that is being prepared, or was sent back, to Finance for review. */
  async submit(id: string, userId: string) {
    const before = await this.prisma.payrollRun.findUnique({ where: { id }, select: { status: true } });
    if (!before) throw new NotFoundException('Payroll run not found');
    const claimed = await this.prisma.payrollRun.updateMany({
      where: { id, status: { in: [FinancePayrollRunStatus.PREPARING, FinancePayrollRunStatus.RETURNED] } },
      data: { status: FinancePayrollRunStatus.PENDING_REVIEW, reviewNote: null },
    });
    if (claimed.count === 0) throw new ConflictException('Only runs being prepared or sent back can be sent for review');
    await this.audit.record({ entityType: 'PAYROLL_RUN', entityId: id, action: before.status === FinancePayrollRunStatus.RETURNED ? 'PAYROLL_RESUBMITTED' : 'PAYROLL_SUBMITTED', actorUserId: userId });
    return this.getRun(id);
  }

  /** Older name for submit, kept for existing callers. */
  resubmit(id: string, userId: string) {
    return this.submit(id, userId);
  }

  /**
   * Finalize (not the person who prepared it): one verified, approved expense per employee for the net pay,
   * and the advance recoveries are written. Both happen in one transaction.
   */
  // ── Variable pay approval (Department Head) ──────────────────────────────────

  /** Departments whose variable pay this person approves; null means every department. */
  private async approvalScope(userId: string): Promise<string[] | null> {
    const roles = (await this.prisma.userRole.findMany({ where: { userId }, select: { role: { select: { code: true } } } })).map((r) => r.role.code);
    if (roles.some((r) => ANY_DEPARTMENT_APPROVERS.includes(r))) return null;
    return Object.entries(DEPARTMENT_HEAD_ROLES).filter(([, heads]) => heads.some((h) => roles.includes(h))).map(([dept]) => dept);
  }

  /** Variable pay waiting for this person's approval: their departments, never their own pay or what they added. */
  async pendingApprovals(userId: string) {
    const scope = await this.approvalScope(userId);
    if (scope && scope.length === 0) return [];
    const items = await this.prisma.payrollEntryItem.findMany({
      where: {
        kind: PayrollItemKind.ADDITION,
        active: true,
        approvedAt: null,
        createdBy: { not: userId },
        entry: {
          run: { status: { in: OPEN } },
          employee: { userId: { not: userId }, ...(scope ? { department: { code: { in: scope } } } : {}) },
        },
      },
      orderBy: { createdAt: 'asc' },
      include: { entry: { include: { run: { select: { id: true, businessId: true, period: true } }, employee: { select: { firstName: true, lastName: true, businessId: true, department: { select: { name: true } } } } } } },
    });
    return items.map((i) => ({
      id: i.id,
      label: i.label,
      amount: i.amount.toFixed(2),
      currency: i.entry.currency,
      addedAt: i.createdAt,
      run: i.entry.run,
      employee: { name: `${i.entry.employee.firstName} ${i.entry.employee.lastName}`.trim(), number: i.entry.employee.businessId, department: i.entry.employee.department.name },
    }));
  }

  /** The Department Head approves variable pay, or turns it down with a reason (which takes it off the pay). */
  async decideItem(itemId: string, approve: boolean, reason: string | undefined, userId: string) {
    const item = await this.prisma.payrollEntryItem.findUnique({
      where: { id: itemId },
      include: { entry: { include: { employee: { select: { userId: true, department: { select: { code: true } } } } } } },
    });
    if (!item || !item.active) throw new NotFoundException('Item not found');
    if (item.kind !== PayrollItemKind.ADDITION) throw new BadRequestException('Only variable pay (additions) needs approval');
    if (item.approvedAt) throw new ConflictException('This was already approved');
    if (item.entry.employee.userId === userId) throw new ForbiddenException('You cannot approve your own pay');
    if (item.createdBy === userId) throw new ForbiddenException('You added this, so someone else has to approve it');
    const scope = await this.approvalScope(userId);
    if (scope && !scope.includes(item.entry.employee.department.code)) {
      throw new ForbiddenException("Only the employee's Department Head or the CEO can approve this");
    }
    const note = reason?.trim();
    if (!approve && !note) throw new BadRequestException('Say why you are turning this down');

    await this.prisma.$transaction(async (tx) => {
      await this.openEntry(tx, item.entryId);
      const now = new Date();
      const claimed = await tx.payrollEntryItem.updateMany({
        where: { id: itemId, active: true, approvedAt: null },
        data: approve ? { approvedBy: userId, approvedAt: now } : { active: false, rejectedBy: userId, rejectedAt: now, rejectReason: note },
      });
      if (claimed.count === 0) throw new ConflictException('Someone else just decided this');
      if (!approve) await this.recompute(tx, item.entryId);
      await this.audit.recordInTx(tx, {
        entityType: 'PAYROLL_ENTRY',
        entityId: item.entryId,
        action: approve ? 'PAYROLL_ITEM_APPROVED' : 'PAYROLL_ITEM_REJECTED',
        actorUserId: userId,
        newValue: { itemId, label: item.label, amount: item.amount.toFixed(2), ...(note ? { reason: note } : {}) },
      });
    });
    return this.entryRow(item.entryId);
  }

  /** Each employee's attendance for the payroll month, from the staff attendance report. */
  private async attendanceFor(period: string, employeeIds: string[]): Promise<Map<string, PayrollAttendance>> {
    const out = new Map<string, PayrollAttendance>();
    if (employeeIds.length === 0) return out;
    const report = await this.attendance.getAttendanceReport('', { month: period }, { allDepartments: true });
    const wanted = new Set(employeeIds);
    for (const e of report.employees) {
      if (!wanted.has(e.id)) continue;
      const unpaid = e.dailyRecords.filter((d) => d.status === 'ON_LEAVE' && d.leave?.leaveType === 'UNPAID').length;
      out.set(e.id, {
        workingDays: e.expectedWorkingDays + e.onLeaveDays,
        presentDays: e.presentDays,
        lateDays: e.lateDays,
        leaveDays: e.onLeaveDays,
        unpaidLeaveDays: unpaid,
        absentDays: e.absentDays,
        unmarkedDays: e.unmarkedDays,
      });
    }
    return out;
  }

  async finalize(id: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const run = await tx.payrollRun.findUnique({ where: { id }, include: { entries: { include: { employee: true } } } });
      if (!run) throw new NotFoundException('Payroll run not found');
      if (run.status !== FinancePayrollRunStatus.PENDING_REVIEW) throw new ConflictException('Only runs waiting for review can be finalized');
      if (run.preparedBy === userId) throw new ForbiddenException('You prepared this run, so someone else has to finalize it');
      if (run.entries.length === 0) throw new BadRequestException('This run has no entries');
      const waiting = await tx.payrollEntryItem.findFirst({
        where: { entry: { runId: id }, kind: PayrollItemKind.ADDITION, active: true, approvedAt: null },
        include: { entry: { include: { employee: { select: { firstName: true, lastName: true } } } } },
      });
      if (waiting) {
        throw new ConflictException(
          `"${waiting.label}" for ${waiting.entry.employee.firstName} ${waiting.entry.employee.lastName} is waiting for their Department Head's approval. Variable pay must be approved or turned down before the run is finalized.`,
        );
      }
      const clash = (await this.onOlderPayroll(tx, run.period, run.entries.map((e) => e.employeeId)))[0];
      if (clash) {
        throw new ConflictException(
          `${clash.employee.firstName} ${clash.employee.lastName} (${clash.employee.businessId}) is already in older payroll run ${clash.payrollRun.businessId} for ${run.period}. Cancel this run and prepare it again to leave them out.`,
        );
      }

      for (const entry of run.entries) {
        const name = `${entry.employee.firstName} ${entry.employee.lastName}`.trim();
        let expenseId: string | null = null;
        if (entry.netPay.gt(0)) {
          const expense = await this.expenses.receiveFromModule(
            {
              sourceModule: ExpenseSource.HR,
              sourceReference: `PAYROLL-${entry.id}`,
              expenseDate: new Date(),
              department: ExpenseDepartment.HR,
              category: ExpenseCategory.SALARIES,
              description: `Salary ${run.period}: ${name} (${run.businessId})`,
              payeeName: name,
              amount: entry.netPay,
              currency: entry.currency,
              actorUserId: run.preparedBy,
            },
            tx,
            { autoVerifiedBy: userId, autoApprovedBy: userId },
          );
          expenseId = expense.id;
        }
        if (entry.advanceRecovery.gt(0)) await this.recover(tx, entry.id, entry.employeeId, entry.currency, entry.advanceRecovery);
        if (expenseId) await tx.payrollEntry.update({ where: { id: entry.id }, data: { expenseId } });
      }

      const claimed = await tx.payrollRun.updateMany({
        where: { id, status: FinancePayrollRunStatus.PENDING_REVIEW },
        data: { status: FinancePayrollRunStatus.FINALIZED, finalizedBy: userId, finalizedAt: new Date() },
      });
      if (claimed.count === 0) throw new ConflictException('This run was just finalized by someone else');
      await this.audit.recordInTx(tx, { entityType: 'PAYROLL_RUN', entityId: id, action: 'PAYROLL_FINALIZED', actorUserId: userId, newValue: { period: run.period, entries: run.entries.length } });
    });
    return this.getRun(id);
  }

  /** Takes recovered money off the employee's open advances, oldest first. */
  private async recover(tx: PrismaTxClient, entryId: string, employeeId: string, currency: Currency, amount: Prisma.Decimal) {
    const advances = await tx.salaryAdvance.findMany({ where: { employeeId, currency, status: AdvanceStatus.PAID }, orderBy: { createdAt: 'asc' } });
    let left = amount;
    for (const adv of advances) {
      if (left.lte(0)) break;
      const open = adv.amount.sub(adv.recovered);
      if (open.lte(0)) continue;
      const take = Prisma.Decimal.min(open, left);
      await tx.advanceRecovery.create({ data: { advanceId: adv.id, entryId, amount: take } });
      await tx.salaryAdvance.update({ where: { id: adv.id }, data: { recovered: adv.recovered.add(take) } });
      left = left.sub(take);
    }
    if (left.gt(0)) throw new BadRequestException('Not enough open advance to recover that amount');
  }

  /** Cancel a run. A finalized one needs every salary expense unpaid; recoveries are undone with negative rows. */
  async cancel(id: string, reason: string, userId: string) {
    const run = await this.prisma.payrollRun.findUnique({ where: { id }, include: { entries: true } });
    if (!run) throw new NotFoundException('Payroll run not found');
    if (run.status === FinancePayrollRunStatus.CANCELLED) throw new ConflictException('This run is already cancelled');

    if (run.status === FinancePayrollRunStatus.FINALIZED) {
      const expenseIds = run.entries.map((e) => e.expenseId).filter((v): v is string => !!v);
      const expenses = await this.prisma.expense.findMany({ where: { id: { in: expenseIds } } });
      if (expenses.some((e) => e.amountPaid.gt(0))) throw new BadRequestException('Some salaries are already paid. Reverse those payments in Money out first.');
      for (const e of expenses) if (!e.cancelledAt) await this.expenses.cancel(e.id, `Payroll ${run.businessId} cancelled: ${reason}`, userId);
    }
    await this.prisma.$transaction(async (tx) => {
      const recoveries = await tx.advanceRecovery.findMany({ where: { entryId: { in: run.entries.map((e) => e.id) } } });
      const net = new Map<string, { advanceId: string; entryId: string; amount: Prisma.Decimal }>();
      for (const r of recoveries) {
        const key = `${r.advanceId}|${r.entryId}`;
        const cur = net.get(key) ?? { advanceId: r.advanceId, entryId: r.entryId, amount: ZERO };
        net.set(key, { ...cur, amount: cur.amount.add(r.amount) });
      }
      for (const n of net.values()) {
        if (n.amount.lte(0)) continue;
        await tx.advanceRecovery.create({ data: { advanceId: n.advanceId, entryId: n.entryId, amount: n.amount.neg() } });
        const adv = await tx.salaryAdvance.findUniqueOrThrow({ where: { id: n.advanceId } });
        await tx.salaryAdvance.update({ where: { id: n.advanceId }, data: { recovered: adv.recovered.sub(n.amount) } });
      }
      await tx.payrollRun.update({ where: { id }, data: { status: FinancePayrollRunStatus.CANCELLED, cancelReason: reason } });
      await this.audit.recordInTx(tx, { entityType: 'PAYROLL_RUN', entityId: id, action: 'PAYROLL_CANCELLED', actorUserId: userId, reason });
    });
    return this.getRun(id);
  }

  // ── Reading ─────────────────────────────────────────────────────────────────

  async listRuns(query: ListRunsQueryDto) {
    const runs = await this.prisma.payrollRun.findMany({
      where: { ...(query.period ? { period: query.period } : {}), status: { not: FinancePayrollRunStatus.CANCELLED } },
      orderBy: [{ period: 'desc' }, { createdAt: 'desc' }],
      take: query.pageSize ?? 25,
      include: { entries: { select: { currency: true, netPay: true, expenseId: true } } },
    });
    const expenses = await this.expensesOf(runs.flatMap((r) => r.entries));
    return runs.map((r) => ({ ...this.presentRun(r, r.entries.length, this.totals(r.entries)), payment: this.runPayment(r.status, r.entries, expenses) }));
  }

  private async expensesOf(entries: Array<{ expenseId: string | null }>) {
    const ids = entries.map((e) => e.expenseId).filter((v): v is string => !!v);
    const rows = ids.length ? await this.prisma.expense.findMany({ where: { id: { in: ids } }, select: { id: true, amount: true, amountPaid: true, cancelledAt: true } }) : [];
    return new Map(rows.map((e) => [e.id, e]));
  }

  /**
   * How much of a finalized run is paid: Paid when every salary is paid in full, Partially paid once
   * anything is paid. Runs not finalized yet have nothing to pay.
   */
  private runPayment(
    status: FinancePayrollRunStatus,
    entries: Array<{ currency: Currency; netPay: Prisma.Decimal; expenseId: string | null }>,
    expenses: Map<string, { amount: Prisma.Decimal; amountPaid: Prisma.Decimal; cancelledAt: Date | null }>,
  ) {
    if (status !== FinancePayrollRunStatus.FINALIZED) return null;
    const byCurrency = new Map<Currency, { paid: Prisma.Decimal; remaining: Prisma.Decimal }>();
    let anyPaid = false;
    let allPaid = true;
    for (const e of entries) {
      const expense = e.expenseId ? expenses.get(e.expenseId) : undefined;
      if (!expense || expense.cancelledAt) continue;
      const t = byCurrency.get(e.currency) ?? { paid: ZERO, remaining: ZERO };
      const remaining = Prisma.Decimal.max(expense.amount.sub(expense.amountPaid), ZERO);
      byCurrency.set(e.currency, { paid: t.paid.add(expense.amountPaid), remaining: t.remaining.add(remaining) });
      if (expense.amountPaid.gt(0)) anyPaid = true;
      if (remaining.gt(0)) allPaid = false;
    }
    return {
      status: allPaid ? 'PAID' : anyPaid ? 'PARTIALLY_PAID' : 'UNPAID',
      byCurrency: [...byCurrency.entries()].map(([currency, t]) => ({ currency, paid: t.paid.toFixed(2), remaining: t.remaining.toFixed(2) })),
    };
  }

  /**
   * One row per employee per month (non-cancelled runs unless asked), with what was paid. Filters by
   * month range, employee, department, payroll status and payment status; totals cover every match.
   */
  async listRecords(query: ListPayrollRecordsQueryDto) {
    const and: Prisma.PayrollEntryWhereInput[] = [];
    const runWhere: Prisma.PayrollRunWhereInput = {
      status: query.status ?? { not: FinancePayrollRunStatus.CANCELLED },
      ...(query.periodFrom || query.periodTo ? { period: { ...(query.periodFrom ? { gte: query.periodFrom } : {}), ...(query.periodTo ? { lte: query.periodTo } : {}) } } : {}),
    };
    and.push({ run: runWhere });
    const words = query.search?.trim() ? query.search.trim().split(/\s+/).slice(0, 5) : [];
    for (const w of words) {
      and.push({
        employee: {
          OR: [{ firstName: { contains: w, mode: 'insensitive' } }, { lastName: { contains: w, mode: 'insensitive' } }, { businessId: { contains: w, mode: 'insensitive' } }],
        },
      });
    }
    if (query.department) and.push({ employee: { departmentId: query.department } });
    if (query.paymentStatus === 'NOTHING_TO_PAY') {
      and.push({ run: { status: FinancePayrollRunStatus.FINALIZED }, expenseId: null });
    } else if (query.paymentStatus) {
      const paid =
        query.paymentStatus === 'UNPAID'
          ? Prisma.sql`"amount_paid" = 0`
          : query.paymentStatus === 'PARTIALLY_PAID'
            ? Prisma.sql`"amount_paid" > 0 AND "amount_paid" < "amount"`
            : Prisma.sql`"amount_paid" >= "amount"`;
      const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "expenses" WHERE "source_module" = 'HR' AND "category" = 'SALARIES' AND "cancelled_at" IS NULL AND ${paid}`;
      and.push({ run: { status: FinancePayrollRunStatus.FINALIZED }, expenseId: { in: rows.map((r) => r.id) } });
    }
    const where: Prisma.PayrollEntryWhereInput = { AND: and };
    const pageSize = query.pageSize ?? 25;
    const page = query.page ?? 1;
    const [total, rows, all] = await Promise.all([
      this.prisma.payrollEntry.count({ where }),
      this.prisma.payrollEntry.findMany({
        where,
        orderBy: [{ run: { period: 'desc' } }, { employee: { firstName: 'asc' } }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          run: { select: { id: true, businessId: true, period: true, status: true } },
          employee: { select: { id: true, businessId: true, firstName: true, lastName: true, department: { select: { name: true } } } },
        },
      }),
      this.prisma.payrollEntry.findMany({ where, select: { currency: true, netPay: true, expenseId: true, run: { select: { status: true } } }, take: 5000 }),
    ]);
    const expenses = await this.expensesOf([...rows, ...all]);
    const totals = new Map<Currency, { netPay: Prisma.Decimal; paid: Prisma.Decimal; outstanding: Prisma.Decimal }>();
    for (const e of all) {
      const t = totals.get(e.currency) ?? { netPay: ZERO, paid: ZERO, outstanding: ZERO };
      const x = e.expenseId ? expenses.get(e.expenseId) : undefined;
      const live = x && !x.cancelledAt ? x : undefined;
      totals.set(e.currency, {
        netPay: t.netPay.add(e.netPay),
        paid: t.paid.add(live?.amountPaid ?? ZERO),
        outstanding: t.outstanding.add(live ? Prisma.Decimal.max(live.amount.sub(live.amountPaid), ZERO) : ZERO),
      });
    }
    return {
      data: rows.map((e) => {
        const x = e.expenseId ? expenses.get(e.expenseId) : undefined;
        return {
          id: e.id,
          period: e.run.period,
          runId: e.run.id,
          runNumber: e.run.businessId,
          runStatus: e.run.status,
          employeeId: e.employee.id,
          employeeNumber: e.employee.businessId,
          employeeName: `${e.employee.firstName} ${e.employee.lastName}`.trim(),
          department: e.employee.department.name,
          currency: e.currency,
          gross: e.baseSalary.add(e.allowances).add(e.additions).toFixed(2),
          deductions: e.deductions.toFixed(2),
          advanceRecovery: e.advanceRecovery.toFixed(2),
          netPay: e.netPay.toFixed(2),
          paid: (x && !x.cancelledAt ? x.amountPaid : ZERO).toFixed(2),
          remaining: (x && !x.cancelledAt ? Prisma.Decimal.max(x.amount.sub(x.amountPaid), ZERO) : ZERO).toFixed(2),
          paymentStatus: this.entryPaymentStatus(e.run.status, e.netPay, x),
          expenseId: e.expenseId,
        };
      }),
      totals: [...totals.entries()].map(([currency, t]) => ({ currency, netPay: t.netPay.toFixed(2), paid: t.paid.toFixed(2), outstanding: t.outstanding.toFixed(2) })),
      pagination: { page, pageSize, total, hasNextPage: page * pageSize < total },
    };
  }

  private entryPaymentStatus(runStatus: FinancePayrollRunStatus, netPay: Prisma.Decimal, expense?: { amount: Prisma.Decimal; amountPaid: Prisma.Decimal; cancelledAt: Date | null }) {
    if (runStatus !== FinancePayrollRunStatus.FINALIZED) return 'NOT_FINAL';
    if (!expense) return netPay.gt(0) ? 'UNPAID' : 'NOTHING_TO_PAY';
    return expensePaymentStatus(expense);
  }

  /** Departments that have employees with payroll entries, for the filter. */
  async recordFilterOptions() {
    const departments = await this.prisma.department.findMany({
      where: { employees: { some: { payrollEntries: { some: {} } } } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return { departments };
  }

  /** An employee's salary history: terms over time, every payroll month with what was paid, and advances. */
  async employeeHistory(employeeId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: {
        department: { select: { name: true } },
        salaryTerms: { orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] },
        payrollEntries: {
          where: { run: { status: { not: FinancePayrollRunStatus.CANCELLED } } },
          include: { run: { select: { id: true, businessId: true, period: true, status: true } } },
        },
        salaryAdvances: { orderBy: { createdAt: 'desc' }, include: { recoveries: { include: { entry: { select: { run: { select: { period: true, status: true } } } } } } } },
      },
    });
    if (!employee) throw new NotFoundException('Employee not found');
    const expenseIds = employee.payrollEntries.map((e) => e.expenseId).filter((v): v is string => !!v);
    const expenses = expenseIds.length
      ? await this.prisma.expense.findMany({
          where: { id: { in: expenseIds } },
          include: { payments: { where: { status: 'POSTED' }, orderBy: { paidAt: 'asc' }, select: { paidAt: true, amount: true, method: true, reference: true } } },
        })
      : [];
    const byId = new Map(expenses.map((e) => [e.id, e]));
    const entries = [...employee.payrollEntries].sort((a, b) => b.run.period.localeCompare(a.run.period));
    return {
      id: employee.id,
      businessId: employee.businessId,
      name: `${employee.firstName} ${employee.lastName}`.trim(),
      department: employee.department.name,
      employmentStatus: employee.employmentStatus,
      terms: employee.salaryTerms.map((t) => ({
        id: t.id,
        currency: t.currency,
        baseSalary: t.baseSalary.toFixed(2),
        allowances: t.allowances.toFixed(2),
        recurringDeductions: t.recurringDeductions.toFixed(2),
        effectiveFrom: t.effectiveFrom,
        note: t.note,
      })),
      payroll: entries.map((e) => {
        const x = e.expenseId ? byId.get(e.expenseId) : undefined;
        return {
          entryId: e.id,
          period: e.run.period,
          runId: e.run.id,
          runNumber: e.run.businessId,
          runStatus: e.run.status,
          currency: e.currency,
          gross: e.baseSalary.add(e.allowances).add(e.additions).toFixed(2),
          deductions: e.deductions.toFixed(2),
          advanceRecovery: e.advanceRecovery.toFixed(2),
          netPay: e.netPay.toFixed(2),
          paid: (x && !x.cancelledAt ? x.amountPaid : ZERO).toFixed(2),
          paymentStatus: this.entryPaymentStatus(e.run.status, e.netPay, x),
          payments: (x?.payments ?? []).map((p) => ({ paidAt: p.paidAt, amount: p.amount.toFixed(2), method: p.method, reference: p.reference })),
        };
      }),
      advances: employee.salaryAdvances.map((a) => ({
        id: a.id,
        businessId: a.businessId,
        amount: a.amount.toFixed(2),
        currency: a.currency,
        status: a.status,
        reason: a.reason,
        paidAt: a.paidAt,
        paymentMethod: a.paymentMethod,
        paymentReference: a.paymentReference,
        recovered: a.recovered.toFixed(2),
        outstanding: a.status === AdvanceStatus.PAID ? a.amount.sub(a.recovered).toFixed(2) : '0.00',
        // Net recovery per month (a cancelled run gives its recovery back with a negative row).
        recoveries: [
          ...a.recoveries
            .reduce((m, r) => m.set(r.entry.run.period, (m.get(r.entry.run.period) ?? ZERO).add(r.amount)), new Map<string, Prisma.Decimal>())
            .entries(),
        ]
          .filter(([, amount]) => amount.gt(0))
          .sort(([x], [y]) => x.localeCompare(y))
          .map(([period, amount]) => ({ period, amount: amount.toFixed(2) })),
      })),
    };
  }

  async getRun(id: string, db: PrismaService | PrismaTxClient = this.prisma) {
    const run = await db.payrollRun.findUnique({
      where: { id },
      include: { entries: { include: { employee: { select: { firstName: true, lastName: true, businessId: true } }, items: { where: { active: true }, orderBy: { createdAt: 'asc' } } }, orderBy: { createdAt: 'asc' } } },
    });
    if (!run) throw new NotFoundException('Payroll run not found');
    const expenses = await db.expense.findMany({ where: { id: { in: run.entries.map((e) => e.expenseId).filter((v): v is string => !!v) } } });
    const byId = new Map(expenses.map((e) => [e.id, e]));
    const outstandings = new Map<string, Prisma.Decimal>();
    for (const e of run.entries) outstandings.set(e.id, await this.outstandingAdvance(db, e.employeeId, e.currency));
    const attendance = await this.attendanceFor(run.period, run.entries.map((e) => e.employeeId));
    return {
      ...this.presentRun(run, run.entries.length, this.totals(run.entries)),
      payment: this.runPayment(run.status, run.entries, byId),
      entries: run.entries.map((e) => {
        const expense = e.expenseId ? byId.get(e.expenseId) : undefined;
        return {
          id: e.id,
          employeeId: e.employeeId,
          employeeName: `${e.employee.firstName} ${e.employee.lastName}`.trim(),
          employeeNumber: e.employee.businessId,
          currency: e.currency,
          baseSalary: e.baseSalary.toFixed(2),
          allowances: e.allowances.toFixed(2),
          recurringDeductions: e.recurringDeductions.toFixed(2),
          additions: e.additions.toFixed(2),
          deductions: e.deductions.toFixed(2),
          advanceRecovery: e.advanceRecovery.toFixed(2),
          netPay: e.netPay.toFixed(2),
          advanceOpen: (outstandings.get(e.id) ?? ZERO).toFixed(2),
          attendance: attendance.get(e.employeeId) ?? null,
          items: e.items.map((i) => ({
            id: i.id,
            kind: i.kind,
            label: i.label,
            amount: i.amount.toFixed(2),
            // Variable pay waits for the Department Head while the run is open; deductions need no approval.
            // Runs finalized before this rule (2026-12-22) carry no decision, so they show none.
            approval: i.kind !== PayrollItemKind.ADDITION ? null : i.approvedAt ? 'APPROVED' : OPEN.includes(run.status) ? 'WAITING' : null,
          })),
          expense: expense ? { id: expense.id, businessId: expense.businessId, paymentStatus: expensePaymentStatus(expense), remaining: expense.amount.sub(expense.amountPaid).toFixed(2), requiresApproval: !expense.cancelledAt && needsApproval(expense) } : null,
        };
      }),
    };
  }

  private async entryRow(entryId: string) {
    const entry = await this.prisma.payrollEntry.findUniqueOrThrow({ where: { id: entryId } });
    return (await this.getRun(entry.runId)).entries.find((e) => e.id === entryId);
  }

  /** Everything for a printable payslip. */
  async payslip(entryId: string) {
    const entry = await this.prisma.payrollEntry.findUnique({
      where: { id: entryId },
      include: { run: true, employee: { select: { firstName: true, lastName: true, businessId: true, department: { select: { name: true } } } }, items: { where: { active: true } } },
    });
    if (!entry || entry.run.status === FinancePayrollRunStatus.CANCELLED) throw new NotFoundException('Payslip not found');
    const expense = entry.expenseId ? await this.prisma.expense.findUnique({ where: { id: entry.expenseId } }) : null;
    const advanceOpen = await this.outstandingAdvance(this.prisma, entry.employeeId, entry.currency);
    return {
      id: entry.id,
      runNumber: entry.run.businessId,
      period: entry.run.period,
      status: entry.run.status,
      employee: { name: `${entry.employee.firstName} ${entry.employee.lastName}`.trim(), number: entry.employee.businessId, department: entry.employee.department.name },
      currency: entry.currency,
      earnings: [
        { label: 'Base salary', amount: entry.baseSalary.toFixed(2) },
        ...(entry.allowances.gt(0) ? [{ label: 'Allowances', amount: entry.allowances.toFixed(2) }] : []),
        ...entry.items.filter((i) => i.kind === PayrollItemKind.ADDITION).map((i) => ({ label: i.label, amount: i.amount.toFixed(2) })),
      ],
      deductions: [
        ...(entry.recurringDeductions.gt(0) ? [{ label: 'Recurring deductions', amount: entry.recurringDeductions.toFixed(2) }] : []),
        ...entry.items.filter((i) => i.kind === PayrollItemKind.DEDUCTION).map((i) => ({ label: i.label, amount: i.amount.toFixed(2) })),
        ...(entry.advanceRecovery.gt(0) ? [{ label: 'Salary advance recovered', amount: entry.advanceRecovery.toFixed(2) }] : []),
      ],
      netPay: entry.netPay.toFixed(2),
      advanceBalanceAfter: entry.run.status === FinancePayrollRunStatus.FINALIZED ? advanceOpen.toFixed(2) : advanceOpen.sub(entry.advanceRecovery).toFixed(2),
      paymentStatus: expense ? expensePaymentStatus(expense) : entry.netPay.gt(0) ? 'UNPAID' : 'NOTHING_TO_PAY',
    };
  }

  private totals(entries: Array<{ currency: Currency; netPay: Prisma.Decimal }>) {
    const map = new Map<Currency, Prisma.Decimal>();
    for (const e of entries) map.set(e.currency, (map.get(e.currency) ?? ZERO).add(e.netPay));
    return [...map.entries()].map(([currency, total]) => ({ currency, netPay: total.toFixed(2) }));
  }

  private presentRun(r: Prisma.PayrollRunGetPayload<object>, employees: number, totals: Array<{ currency: Currency; netPay: string }>) {
    return {
      id: r.id,
      businessId: r.businessId,
      period: r.period,
      status: r.status,
      reviewNote: r.reviewNote,
      cancelReason: r.cancelReason,
      preparedBy: r.preparedBy,
      finalizedAt: r.finalizedAt,
      employees,
      totals,
    };
  }
}
