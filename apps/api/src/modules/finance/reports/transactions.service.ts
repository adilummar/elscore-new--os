import { BadRequestException, Injectable } from '@nestjs/common';
import { Currency, Prisma } from '@prisma/client';

import { PrismaService } from '../../../common/prisma/prisma.service';
import { businessToday } from '../business-day';
import { needsApproval } from '../expenses/expense.util';
import { DirectoryService } from '../receivables/directory.service';

import { TransactionsQueryDto } from './dto/reports.dto';

export const TRANSACTION_TYPES = ['revenue', 'collections', 'expenses', 'refunds', 'tutor-payments', 'payroll', 'other-payments'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

/** One set of statuses across every Finance record, as the dashboard document lists them. */
export const TRANSACTION_STATUSES = ['PENDING_VERIFICATION', 'PENDING_APPROVAL', 'APPROVED', 'PAID', 'REJECTED', 'RETURNED', 'CANCELLED', 'OVERDUE', 'OPEN'] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export interface TransactionRow {
  id: string;
  type: TransactionType;
  reference: string;
  date: Date;
  title: string;
  detail: string;
  department: string | null;
  amount: string;
  currency: Currency;
  status: TransactionStatus;
  href: string;
  /** Where the money went or came from: the account names, "Bank, not confirmed yet" before Finance picks one, or null when no money has moved. */
  account: string | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}/;
const day = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`);
const paidUp = (e: { amount: Prisma.Decimal; amountPaid: Prisma.Decimal } | null | undefined) => !!e && e.amountPaid.gte(e.amount);
const POSTED_ACCOUNTS = { where: { status: 'POSTED' as const }, select: { accountId: true } };
const INTO_LABEL = { BANK: 'Bank, not confirmed yet', CASH: 'Cash, not confirmed yet' } as const;

const OTHER_CATEGORIES = { notIn: ['SALARIES', 'TUTOR_PAYMENTS', 'REFUNDS'] } as Prisma.EnumExpenseCategoryFilter;

/**
 * The records behind Finance Home, filtered by type, status, period, department and account.
 * Each source keeps its own rules; this only reads them and maps their states onto one list.
 * An account filter keeps only records whose money went through that account.
 */
@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly directory: DirectoryService,
  ) {}

  async list(q: TransactionsQueryDto) {
    const today = businessToday();
    for (const v of [q.from, q.to]) if (v && !ISO.test(v)) throw new BadRequestException('Dates must look like 2026-11-30');
    const to = q.to ? day(q.to) : today;
    const from = q.from ? day(q.from) : new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
    if (from > to) throw new BadRequestException('The start date is after the end date');
    const dayAfter = new Date(to.getTime() + 86400000);
    const fromMonth = from.toISOString().slice(0, 7);
    const toMonth = to.toISOString().slice(0, 7);
    const dep = q.department ?? null;
    const billDep = dep === 'SALES' || dep === 'ACADEMICS' ? dep : null;
    const take = q.limit ?? 50;
    const wanted = (t: TransactionType) => !q.type || q.type === t;
    const acct = q.accountId;
    const out: TransactionRow[] = [];
    // Payments keep only the account id; there are few accounts, so read every name once.
    const accountName = new Map((await this.prisma.financeAccount.findMany({ select: { id: true, name: true } })).map((a) => [a.id, a.name]));
    /** The distinct accounts of the payments made so far, or null when nothing is paid yet. */
    const accountsOf = (payments: ReadonlyArray<{ accountId: string }> | undefined) => {
      const names = [...new Set((payments ?? []).map((p) => accountName.get(p.accountId) ?? 'Unknown account'))];
      return names.length ? names.join(', ') : null;
    };

    // Bills issued in the period. Bills have no account, so an account filter leaves them out.
    if (wanted('revenue') && (!dep || billDep) && !acct) {
      const bills = await this.prisma.invoice.findMany({
        where: { status: { notIn: ['DRAFT'] }, issuedAt: { gte: from, lt: dayAfter }, ...(billDep ? { sourceDepartment: billDep } : {}) },
        include: { student: { select: { firstName: true, lastName: true } } },
        orderBy: { issuedAt: 'desc' },
        take,
      });
      for (const b of bills) {
        const owed = b.total.sub(b.amountPaid);
        const status: TransactionStatus =
          b.status === 'VOIDED' ? 'CANCELLED' : owed.lte(0) ? 'PAID' : b.dueDate && b.dueDate < today ? 'OVERDUE' : 'OPEN';
        out.push({
          id: b.id,
          type: 'revenue',
          reference: b.businessId,
          date: b.issuedAt ?? b.createdAt,
          title: [b.student.firstName, b.student.lastName].filter(Boolean).join(' '),
          detail: b.productName ?? 'Bill',
          department: b.sourceDepartment,
          amount: b.total.toFixed(2),
          currency: b.currency,
          status,
          href: `/finance/money-in/bills/${b.id}`,
          account: null,
        });
      }
    }

    // Payments submitted against bills, by the day the money was paid.
    if (wanted('collections') && (!dep || billDep)) {
      const subs = await this.prisma.paymentSubmission.findMany({
        where: {
          paymentDate: { gte: from, lte: to },
          ...(billDep ? { invoice: { sourceDepartment: billDep } } : {}),
          ...(acct ? { collection: { accountId: acct } } : {}),
        },
        include: { invoice: { select: { businessId: true, sourceDepartment: true, student: { select: { firstName: true, lastName: true } } } }, collection: { select: { status: true, account: { select: { name: true } } } } },
        orderBy: { paymentDate: 'desc' },
        take,
      });
      for (const s of subs) {
        const status: TransactionStatus =
          s.verification === 'VERIFIED' ? (s.collection?.status === 'REVERSED' ? 'CANCELLED' : 'PAID') : s.verification === 'PENDING_VERIFICATION' ? 'PENDING_VERIFICATION' : s.verification === 'RETURNED' ? 'RETURNED' : 'REJECTED';
        out.push({
          id: s.id,
          type: 'collections',
          reference: s.businessId,
          date: s.paymentDate,
          title: [s.invoice.student.firstName, s.invoice.student.lastName].filter(Boolean).join(' '),
          detail: `${s.invoice.businessId} · ${s.paymentMethod}`,
          department: s.invoice.sourceDepartment,
          amount: s.amountReceived.toFixed(2),
          currency: s.currency,
          status,
          href: `/finance/money-in/bills/${s.invoiceId}`,
          account: s.collection?.account.name ?? (s.receivedInto ? INTO_LABEL[s.receivedInto] : null),
        });
      }
    }

    // Expenses recorded in Finance (salaries, tutor payments and refunds have their own types).
    if (wanted('expenses')) {
      const expenses = await this.prisma.expense.findMany({
        where: {
          category: OTHER_CATEGORIES,
          expenseDate: { gte: from, lte: to },
          ...(dep ? { department: dep as never } : {}),
          ...(acct ? { payments: { some: { accountId: acct, status: 'POSTED' } } } : {}),
        },
        include: { payments: POSTED_ACCOUNTS },
        orderBy: { expenseDate: 'desc' },
        take,
      });
      for (const e of expenses) {
        const status: TransactionStatus = e.cancelledAt
          ? 'CANCELLED'
          : e.verification === 'REJECTED'
            ? 'REJECTED'
            : e.verification === 'RETURNED'
              ? 'RETURNED'
              : e.verification === 'PENDING_VERIFICATION'
                ? 'PENDING_VERIFICATION'
                : needsApproval(e)
                  ? 'PENDING_APPROVAL'
                  : paidUp(e)
                    ? 'PAID'
                    : 'APPROVED';
        out.push({
          id: e.id,
          type: 'expenses',
          reference: e.businessId,
          date: e.expenseDate,
          title: e.payeeName ?? e.description,
          detail: e.payeeName ? e.description : e.category.replace(/_/g, ' ').toLowerCase(),
          department: e.department,
          amount: e.amount.toFixed(2),
          currency: e.currency,
          status,
          href: `/finance/money-out/${e.id}`,
          account: accountsOf(e.payments),
        });
      }
    }

    // Refunds, by the day they were asked for.
    if (wanted('refunds') && (!dep || billDep)) {
      const refunds = await this.prisma.collectionRefund.findMany({
        where: {
          requestedAt: { gte: from, lt: dayAfter },
          ...(billDep ? { collection: { invoice: { sourceDepartment: billDep } } } : {}),
          ...(acct ? { expense: { payments: { some: { accountId: acct, status: 'POSTED' } } } } : {}),
        },
        include: { expense: { include: { payments: POSTED_ACCOUNTS } }, collection: { select: { invoice: { select: { id: true, businessId: true, sourceDepartment: true, student: { select: { firstName: true, lastName: true } } } } } } },
        orderBy: { requestedAt: 'desc' },
        take,
      });
      for (const r of refunds) {
        const status: TransactionStatus =
          r.status === 'REQUESTED' ? 'PENDING_APPROVAL' : r.status === 'APPROVED' ? (paidUp(r.expense) ? 'PAID' : 'APPROVED') : r.status === 'REJECTED' ? 'REJECTED' : 'CANCELLED';
        const inv = r.collection.invoice;
        out.push({
          id: r.id,
          type: 'refunds',
          reference: r.businessId,
          date: r.requestedAt,
          title: [inv.student.firstName, inv.student.lastName].filter(Boolean).join(' '),
          detail: `${inv.businessId} · ${r.reason}`,
          department: inv.sourceDepartment,
          amount: r.amount.toFixed(2),
          currency: r.currency,
          status,
          href: `/finance/money-in/bills/${inv.id}`,
          account: accountsOf(r.expense?.payments),
        });
      }
    }

    // Tutor payment statements for months inside the period.
    if (wanted('tutor-payments') && (!dep || dep === 'ACADEMICS')) {
      const statements = await this.prisma.tutorPaymentStatement.findMany({
        where: { period: { gte: fromMonth, lte: toMonth } },
        orderBy: { createdAt: 'desc' },
        take: take * 2,
      });
      const expenses = await this.prisma.expense.findMany({
        where: { id: { in: statements.map((s) => s.expenseId).filter((v): v is string => !!v) } },
        include: { payments: POSTED_ACCOUNTS },
      });
      const byId = new Map(expenses.map((e) => [e.id, e]));
      const names = await this.directory.displayNames(statements.map((s) => s.tutorUserId));
      for (const s of statements) {
        const e = s.expenseId ? byId.get(s.expenseId) : undefined;
        if (acct && !e?.payments.some((p) => p.accountId === acct)) continue;
        const status: TransactionStatus =
          s.status === 'PENDING_REVIEW' ? 'PENDING_APPROVAL' : s.status === 'RETURNED' ? 'RETURNED' : s.status === 'CANCELLED' ? 'CANCELLED' : paidUp(e) ? 'PAID' : 'APPROVED';
        out.push({
          id: s.id,
          type: 'tutor-payments',
          reference: s.businessId,
          date: s.finalizedAt ?? s.createdAt,
          title: names.get(s.tutorUserId) ?? 'Tutor',
          detail: `Classes in ${s.period}`,
          department: 'ACADEMICS',
          amount: s.totalAmount.toFixed(2),
          currency: s.currency,
          status,
          href: `/finance/money-out/tutors/${s.id}`,
          account: accountsOf(e?.payments),
        });
      }
    }

    // Payroll runs for months inside the period, one row per currency.
    if (wanted('payroll') && (!dep || dep === 'HR')) {
      const runs = await this.prisma.payrollRun.findMany({
        where: { period: { gte: fromMonth, lte: toMonth } },
        include: { entries: { select: { id: true, currency: true, netPay: true } } },
        orderBy: { createdAt: 'desc' },
        take,
      });
      const refs = runs.flatMap((r) => r.entries.map((e) => `PAYROLL-${e.id}`));
      const expenses = refs.length
        ? await this.prisma.expense.findMany({ where: { sourceModule: 'HR', sourceReference: { in: refs } }, include: { payments: POSTED_ACCOUNTS } })
        : [];
      const byRef = new Map(expenses.map((e) => [e.sourceReference, e]));
      for (const r of runs) {
        const byCurrency = new Map<Currency, { total: Prisma.Decimal; people: number; paid: boolean; viaAccount: boolean; accounts: Array<{ accountId: string }> }>();
        for (const entry of r.entries) {
          const e = byRef.get(`PAYROLL-${entry.id}`);
          const t = byCurrency.get(entry.currency) ?? { total: new Prisma.Decimal(0), people: 0, paid: true, viaAccount: false, accounts: [] as Array<{ accountId: string }> };
          t.total = t.total.add(entry.netPay);
          t.people++;
          t.paid = t.paid && (entry.netPay.lte(0) || paidUp(e));
          t.viaAccount = t.viaAccount || !!e?.payments.some((p) => p.accountId === acct);
          t.accounts.push(...(e?.payments ?? []));
          byCurrency.set(entry.currency, t);
        }
        for (const [currency, t] of byCurrency) {
          if (acct && !t.viaAccount) continue;
          const status: TransactionStatus =
            r.status === 'PREPARING' || r.status === 'PENDING_REVIEW' ? 'PENDING_APPROVAL' : r.status === 'RETURNED' ? 'RETURNED' : r.status === 'CANCELLED' ? 'CANCELLED' : t.paid ? 'PAID' : 'APPROVED';
          out.push({
            id: `${r.id}-${currency}`,
            type: 'payroll',
            reference: r.businessId,
            date: r.finalizedAt ?? r.createdAt,
            title: `Payroll ${r.period}`,
            detail: `${t.people} ${t.people === 1 ? 'person' : 'people'}`,
            department: 'HR',
            amount: t.total.toFixed(2),
            currency,
            status,
            href: `/finance/money-out/payroll/${r.id}`,
            account: accountsOf(t.accounts),
          });
        }
      }
    }

    // Money taken straight from an account with no source record (bank fees, charges).
    if (wanted('other-payments') && !dep) {
      const entries = await this.prisma.ledgerEntry.findMany({
        where: { sourceModule: 'DIRECT', direction: 'MONEY_OUT', reversesEntryId: null, entryDate: { gte: from, lte: to }, ...(acct ? { accountId: acct } : {}) },
        include: { account: { select: { name: true } } },
        orderBy: { entryDate: 'desc' },
        take,
      });
      for (const l of entries) {
        out.push({
          id: l.id,
          type: 'other-payments',
          reference: l.businessId,
          date: l.entryDate,
          title: l.description,
          detail: l.category ? l.category.toLowerCase() : 'Direct payment',
          department: null,
          amount: l.amount.toFixed(2),
          currency: l.currency,
          status: l.status === 'REVERSED' ? 'CANCELLED' : 'PAID',
          href: `/finance/accounts/${l.accountId}`,
          account: l.account.name,
        });
      }
    }

    const rows = out
      .filter((r) => !q.status || r.status === q.status || (q.status === 'REJECTED' && r.status === 'RETURNED'))
      .filter((r) => !q.currency || r.currency === q.currency)
      .sort((a, b) => b.date.getTime() - a.date.getTime());
    return { rows: rows.slice(0, take), more: rows.length > take };
  }
}
