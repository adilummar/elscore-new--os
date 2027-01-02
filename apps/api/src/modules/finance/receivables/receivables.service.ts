import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  BillSourceDepartment,
  CollectionNoteType,
  Currency,
  InvoiceStatus,
  Prisma,
  UnbilledStatus,
  VerificationStatus,
} from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RbacService } from '../../../common/rbac/rbac.service';
import { businessToday } from '../business-day';
import { paymentStatusOf } from '../income/income.util';

import { DirectoryService } from './directory.service';
import { AssignDto, CloseUnbilledDto, CreateUnbilledDto, ListReceivablesQueryDto, RecordContactDto } from './dto/receivables.dto';
import { BillHours, HEAD_PERMISSION, OWNER_SELECT, ReceivableAccess as Access, billHours, isOwnStudent, receivableAccess } from './receivable-scope';

export type ReceivableKind = 'BILLED' | 'UNBILLED';

export interface ReceivableItem {
  kind: ReceivableKind;
  id: string;
  reference: string;
  student: { id: string; businessId: string; name: string };
  parentName: string | null;
  currency: Currency;
  amountOwed: string;
  totalAmount: string | null;
  status: 'UNPAID' | 'PARTIALLY_PAID' | 'OVERDUE' | 'UNBILLED';
  department: BillSourceDepartment | null;
  /** Due date for a bill, date identified for an unbilled amount. */
  date: Date | null;
  daysOverdue: number;
  reason: string | null;
  /** Bills only: when the bill was made, the month it is for, and what verified collections have paid so far. */
  billDate: Date | null;
  billingMonth: Date | null;
  collected: string | null;
  /** Bills only: sent to Finance but not verified yet, so it is still counted in the amount owed. */
  waiting: string | null;
  /** The parent paid some of the bill, verified or not, and a balance is left. Stays true when the balance is overdue. */
  partPaid: boolean;
  /** Bills only: hours billed, paid and pending. */
  hours: BillHours | null;
  quotationNumber: string | null;
  assignedTo: { userId: string | null; name: string | null; department: BillSourceDepartment | null } | null;
  lastContact: { at: Date; outcome: string | null; notes: string | null } | null;
  /** The outcome of the last contact, or NOT_CONTACTED when nobody has recorded one yet. */
  followUpStatus: string;
  nextFollowUpDate: Date | null;
}

/**
 * Whether someone may open a receivable. Finance sees all of them. Sales and Mentors see those of their own students and what
 * is assigned to them (owner decision 2027-01-01). A department head sees their department's, what is given to it, what they
 * assigned to somebody, and an unbilled amount they recorded.
 */
function canSee(
  access: Access,
  latest: { assignedUserId: string | null; assignedDepartment: BillSourceDepartment | null; createdBy: string } | null | undefined,
  of: { own: boolean; department: BillSourceDepartment | null; recordedBy?: string },
): boolean {
  if (access.readAll) return true;
  if (!access.work) return false;
  if (of.own || (of.department && access.heads.includes(of.department))) return true;
  if (of.recordedBy === access.userId || latest?.assignedUserId === access.userId) return true;
  if (!latest || !access.assign) return false;
  return latest.createdBy === access.userId || (!!latest.assignedDepartment && access.heads.includes(latest.assignedDepartment));
}

/** Whether a bill is part paid: some money came in, verified or waiting for Finance, and it does not cover the bill. */
export function isPartPaid(bill: { amountPaid: Prisma.Decimal; outstanding: Prisma.Decimal }, waiting: Prisma.Decimal): boolean {
  return bill.amountPaid.add(waiting).gt(0) && bill.outstanding.sub(waiting).gt(0);
}

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * Accounts Receivable: money customers still owe. Nothing here is typed by hand for bills: the amount
 * owed is the bill balance, which comes from verified collections. Unbilled amounts are recorded
 * separately until a bill covers them. Follow-ups are an append-only log.
 */
@Injectable()
export class ReceivablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
    private readonly rbac: RbacService,
    private readonly directory: DirectoryService,
  ) {}

  private async access(userId: string): Promise<Access> {
    return receivableAccess(userId, await this.rbac.getPermissionsForUser(userId));
  }

  /** Stops anyone acting on a receivable they may not open. */
  private async assertCanSee(kind: ReceivableKind, id: string, access: Access) {
    if (access.readAll) return;
    const student = { select: OWNER_SELECT };
    const [latest, bill, unbilled] = await Promise.all([
      this.latestAssignment(kind, id),
      kind === 'BILLED' ? this.prisma.invoice.findUnique({ where: { id }, select: { sourceDepartment: true, student } }) : null,
      kind === 'UNBILLED' ? this.prisma.unbilledOutstanding.findUnique({ where: { id }, select: { createdBy: true, responsibleDepartment: true, student } }) : null,
    ]);
    const target = bill ?? unbilled;
    const of = { own: !!target && isOwnStudent(access.userId, target.student), department: bill?.sourceDepartment ?? unbilled?.responsibleDepartment ?? null, recordedBy: unbilled?.createdBy };
    if (!canSee(access, latest, of)) throw new NotFoundException('Receivable not found');
  }

  private latestAssignment(kind: ReceivableKind, id: string) {
    return this.prisma.collectionFollowUp.findFirst({
      where: { ...(kind === 'BILLED' ? { invoiceId: id } : { unbilledId: id }), type: CollectionNoteType.ASSIGNMENT },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ── Reading ─────────────────────────────────────────────────────────────────

  async list(query: ListReceivablesQueryDto, userId: string) {
    const access = await this.access(userId);
    if (!access.readAll && !access.work) throw new ForbiddenException('You cannot see receivables');

    const all = await this.collect(query, access);
    const pageSize = query.pageSize ?? 25;
    const page = query.page ?? 1;

    const totals = new Map<Currency, { billed: Prisma.Decimal; overdue: Prisma.Decimal; unbilled: Prisma.Decimal; hours: Prisma.Decimal }>();
    for (const item of all) {
      const t = totals.get(item.currency) ?? { billed: new Prisma.Decimal(0), overdue: new Prisma.Decimal(0), unbilled: new Prisma.Decimal(0), hours: new Prisma.Decimal(0) };
      const amount = new Prisma.Decimal(item.amountOwed);
      if (item.kind === 'UNBILLED') t.unbilled = t.unbilled.add(amount);
      else {
        t.billed = t.billed.add(amount);
        t.hours = t.hours.add(item.hours?.pending ?? 0);
        if (item.status === 'OVERDUE') t.overdue = t.overdue.add(amount);
      }
      totals.set(item.currency, t);
    }

    return {
      data: all.slice((page - 1) * pageSize, page * pageSize),
      pagination: { page, pageSize, total: all.length, hasNextPage: page * pageSize < all.length },
      totals: [...totals.entries()].map(([currency, t]) => ({
        currency,
        billedOutstanding: t.billed.toFixed(2),
        overdue: t.overdue.toFixed(2),
        unbilled: t.unbilled.toFixed(2),
        pendingHours: t.hours.toFixed(2),
      })),
    };
  }

  private async collect(query: ListReceivablesQueryDto, access: Access): Promise<ReceivableItem[]> {
    const today = businessToday();
    const search = query.search?.trim();
    // Student or parent name, student number, or the bill / unbilled reference. Every word must match
    // somewhere, so a full name ("Sara Nair") finds the person even though first and last are stored apart.
    const words = search ? search.split(/\s+/).slice(0, 5) : [];
    const searchWhere = words.length
      ? {
          AND: words.map((w) => ({
            OR: [
              { businessId: { contains: w, mode: 'insensitive' as const } },
              { student: { firstName: { contains: w, mode: 'insensitive' as const } } },
              { student: { lastName: { contains: w, mode: 'insensitive' as const } } },
              { student: { businessId: { contains: w, mode: 'insensitive' as const } } },
              { student: { lead: { firstName: { contains: w, mode: 'insensitive' as const } } } },
              { student: { lead: { lastName: { contains: w, mode: 'insensitive' as const } } } },
            ],
          })),
        }
      : {};
    // Billing month and due date belong to bills, so either one leaves unbilled amounts out (as status does).
    const billOnly = Boolean(query.status || query.billingMonth || query.dueFrom || query.dueTo);
    const utcDay = (d: string) => new Date(`${d}T00:00:00.000Z`);

    const [bills, unbilled, assignments] = await Promise.all([
      query.kind === 'UNBILLED'
        ? []
        : this.prisma.invoice.findMany({
            where: {
              billType: { not: null },
              status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] },
              outstanding: { gt: 0 },
              ...(query.department ? { sourceDepartment: query.department } : {}),
              ...(query.billingMonth ? { billingMonth: utcDay(`${query.billingMonth}-01`) } : {}),
              ...(query.dueFrom || query.dueTo
                ? { dueDate: { ...(query.dueFrom ? { gte: utcDay(query.dueFrom) } : {}), ...(query.dueTo ? { lte: utcDay(query.dueTo) } : {}) } }
                : {}),
              ...searchWhere,
            },
            include: {
              student: { select: { id: true, businessId: true, firstName: true, lastName: true, ...OWNER_SELECT } },
              lineItems: { where: { type: 'REGISTRATION_FEE' }, select: { totalAmount: true } },
              quotation: { select: { quotationNumber: true } },
              paymentSubmissions: { where: { verification: VerificationStatus.PENDING_VERIFICATION }, select: { amountReceived: true } },
            },
          }),
      query.kind === 'BILLED' || query.kind === 'PART_PAID' || billOnly
        ? []
        : this.prisma.unbilledOutstanding.findMany({
            where: {
              status: UnbilledStatus.OPEN,
              ...(query.department ? { responsibleDepartment: query.department } : {}),
              ...searchWhere,
            },
            include: { student: { select: { id: true, businessId: true, firstName: true, lastName: true, ...OWNER_SELECT } } },
          }),
      this.latestFollowUps(),
    ]);

    const names = await this.directory.displayNames(
      [...assignments.assignment.values()].map((a) => a.assignedUserId).filter((v): v is string => !!v),
    );

    const parent = (s: { lead: { firstName: string | null; lastName: string | null } }) =>
      [s.lead.firstName, s.lead.lastName].filter(Boolean).join(' ') || null;
    const studentOf = (s: { id: string; businessId: string; firstName: string | null; lastName: string | null }) => ({
      id: s.id,
      businessId: s.businessId,
      name: [s.firstName, s.lastName].filter(Boolean).join(' '),
    });
    const follow = (key: string) => {
      const a = assignments.assignment.get(key);
      const c = assignments.contact.get(key);
      return {
        assignedTo: a ? { userId: a.assignedUserId, name: a.assignedUserId ? (names.get(a.assignedUserId) ?? null) : null, department: a.assignedDepartment } : null,
        lastContact: c ? { at: c.createdAt, outcome: c.outcome, notes: c.notes } : null,
        followUpStatus: c?.outcome ?? 'NOT_CONTACTED',
        nextFollowUpDate: c?.nextFollowUpDate ?? null,
      };
    };

    const items: ReceivableItem[] = [];
    for (const b of bills) {
      const status = paymentStatusOf(b);
      if (status === 'PAID' || status === 'CANCELLED') continue;
      if (!canSee(access, assignments.assignment.get(b.id), { own: isOwnStudent(access.userId, b.student), department: b.sourceDepartment })) continue;
      const waiting = b.paymentSubmissions.reduce((sum, s) => sum.add(s.amountReceived), new Prisma.Decimal(0));
      items.push({
        kind: 'BILLED',
        id: b.id,
        reference: b.businessId,
        student: studentOf(b.student),
        parentName: parent(b.student),
        currency: b.currency,
        amountOwed: b.outstanding.toFixed(2),
        totalAmount: b.total.toFixed(2),
        status,
        department: b.sourceDepartment,
        date: b.dueDate,
        daysOverdue: status === 'OVERDUE' && b.dueDate ? Math.floor((today.getTime() - startOfDay(b.dueDate).getTime()) / DAY) : 0,
        reason: b.productName,
        billDate: b.issuedAt ?? b.createdAt,
        billingMonth: b.billingMonth,
        collected: b.amountPaid.toFixed(2),
        waiting: waiting.gt(0) ? waiting.toFixed(2) : null,
        partPaid: isPartPaid(b, waiting),
        hours: billHours(b, b.lineItems.reduce((sum, l) => sum.add(l.totalAmount), new Prisma.Decimal(0))),
        quotationNumber: b.quotation?.quotationNumber ?? null,
        ...follow(b.id),
      });
    }
    for (const u of unbilled) {
      if (!canSee(access, assignments.assignment.get(u.id), { own: isOwnStudent(access.userId, u.student), department: u.responsibleDepartment, recordedBy: u.createdBy })) continue;
      items.push({
        kind: 'UNBILLED',
        id: u.id,
        reference: u.businessId,
        student: studentOf(u.student),
        parentName: parent(u.student),
        currency: u.currency,
        amountOwed: u.amount.toFixed(2),
        totalAmount: null,
        status: 'UNBILLED',
        department: u.responsibleDepartment,
        date: u.identifiedAt,
        daysOverdue: Math.max(0, Math.floor((today.getTime() - startOfDay(u.identifiedAt).getTime()) / DAY)),
        reason: u.reason,
        billDate: null,
        billingMonth: null,
        collected: null,
        waiting: null,
        partPaid: false,
        hours: null,
        quotationNumber: null,
        ...follow(u.id),
      });
    }

    return items
      .filter((i) => query.kind !== 'PART_PAID' || i.partPaid)
      // A late balance is both overdue and part paid, so "Part paid" finds it too.
      .filter((i) => (query.status === 'PARTIALLY_PAID' ? i.partPaid : query.status ? i.status === query.status : true))
      .filter((i) => {
        if (query.assignedTo === 'me') return i.assignedTo?.userId === access.userId;
        if (query.assignedTo === 'unassigned') return !i.assignedTo;
        if (query.assignedTo) return i.assignedTo?.userId === query.assignedTo;
        return true;
      })
      .sort((a, b) => b.daysOverdue - a.daysOverdue || (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0));
  }

  /** Newest assignment and newest contact per receivable. */
  private async latestFollowUps() {
    const rows = await this.prisma.collectionFollowUp.findMany({ orderBy: { createdAt: 'desc' } });
    const assignment = new Map<string, (typeof rows)[number]>();
    const contact = new Map<string, (typeof rows)[number]>();
    for (const r of rows) {
      const key = (r.invoiceId ?? r.unbilledId) as string;
      const target = r.type === CollectionNoteType.ASSIGNMENT ? assignment : contact;
      if (!target.has(key)) target.set(key, r);
    }
    return { assignment, contact };
  }

  async get(kind: ReceivableKind, id: string, userId: string) {
    const access = await this.access(userId);
    const items = await this.collect({ kind }, access);
    const item = items.find((i) => i.id === id);
    if (!item) throw new NotFoundException('Receivable not found');

    const log = await this.prisma.collectionFollowUp.findMany({
      where: kind === 'BILLED' ? { invoiceId: id } : { unbilledId: id },
      orderBy: { createdAt: 'desc' },
    });
    const names = await this.directory.displayNames(log.flatMap((l) => [l.createdBy, l.assignedUserId ?? '']));
    // For closing an unbilled amount: the student's live bills it may have been charged on.
    const bills =
      kind === 'UNBILLED' && (access.readAll || access.heads.length > 0)
        ? await this.prisma.invoice.findMany({
            where: {
              studentId: item.student.id,
              currency: item.currency,
              billType: { not: null },
              status: { not: InvoiceStatus.VOIDED },
              ...(access.readAll ? {} : { sourceDepartment: { in: access.heads } }),
            },
            orderBy: { createdAt: 'desc' },
            take: 50,
            select: { id: true, businessId: true, productName: true, total: true },
          })
        : [];
    return {
      item,
      bills: bills.map((b) => ({ ...b, total: b.total.toFixed(2) })),
      log: log.map((l) => ({
        id: l.id,
        type: l.type,
        outcome: l.outcome,
        notes: l.notes,
        nextFollowUpDate: l.nextFollowUpDate,
        assignedTo: l.assignedUserId ? (names.get(l.assignedUserId) ?? null) : null,
        assignedDepartment: l.assignedDepartment,
        by: names.get(l.createdBy) ?? null,
        at: l.createdAt,
      })),
    };
  }

  // ── Unbilled amounts ────────────────────────────────────────────────────────

  async createUnbilled(dto: CreateUnbilledDto, userId: string) {
    const amount = new Prisma.Decimal(dto.amount);
    if (amount.lte(0)) throw new BadRequestException('Amount must be greater than zero');
    const student = await this.prisma.student.findUnique({ where: { id: dto.studentId }, select: { id: true, businessId: true, firstName: true, lastName: true } });
    if (!student) throw new NotFoundException('Student not found');
    if (dto.assignedUserId) await this.assertAssignable(dto.assignedUserId);

    const created = await this.prisma.$transaction(async (tx) => {
      const businessId = await this.idGenerator.nextIdInTx(tx, 'UBO');
      const row = await tx.unbilledOutstanding.create({
        data: {
          businessId,
          studentId: student.id,
          amount,
          currency: dto.currency,
          reason: dto.reason.trim(),
          responsibleDepartment: dto.responsibleDepartment,
          identifiedAt: dto.identifiedAt ? new Date(dto.identifiedAt) : businessToday(),
          createdBy: userId,
        },
      });
      if (dto.assignedUserId) {
        await tx.collectionFollowUp.create({
          data: { unbilledId: row.id, type: CollectionNoteType.ASSIGNMENT, assignedUserId: dto.assignedUserId, createdBy: userId },
        });
      }
      await this.audit.recordInTx(tx, {
        entityType: 'UNBILLED_OUTSTANDING',
        entityId: row.id,
        action: 'UNBILLED_RECORDED',
        actorUserId: userId,
        newValue: { businessId, student: student.businessId, amount: amount.toFixed(2), currency: dto.currency },
      });
      return row;
    });
    if (dto.assignedUserId) {
      await this.notifyAssignee(dto.assignedUserId, 'UNBILLED', created.id, `${created.businessId} (${[student.firstName, student.lastName].filter(Boolean).join(' ')}, ${amount.toFixed(2)} ${dto.currency} not billed yet)`);
    }
    return created;
  }

  async closeUnbilled(id: string, dto: CloseUnbilledDto, userId: string) {
    await this.assertCanSee('UNBILLED', id, await this.access(userId));
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.unbilledOutstanding.findUnique({ where: { id } });
      if (!row) throw new NotFoundException('Unbilled amount not found');
      if (dto.billId) {
        const bill = await tx.invoice.findUnique({ where: { id: dto.billId }, select: { studentId: true, status: true, currency: true } });
        if (!bill || bill.studentId !== row.studentId || bill.currency !== row.currency || bill.status === InvoiceStatus.VOIDED) {
          throw new BadRequestException('That bill is not a live bill for the same student and currency');
        }
      }
      const claimed = await tx.unbilledOutstanding.updateMany({
        where: { id, status: UnbilledStatus.OPEN },
        data: { status: dto.billId ? UnbilledStatus.BILLED : UnbilledStatus.CLOSED, closedAt: new Date(), closeReason: dto.reason, billedInvoiceId: dto.billId ?? null },
      });
      if (claimed.count === 0) throw new ConflictException('This amount was already closed');
      await this.audit.recordInTx(tx, {
        entityType: 'UNBILLED_OUTSTANDING',
        entityId: id,
        action: dto.billId ? 'UNBILLED_BILLED' : 'UNBILLED_CLOSED',
        actorUserId: userId,
        reason: dto.reason,
      });
      return tx.unbilledOutstanding.findUniqueOrThrow({ where: { id } });
    });
  }

  // ── Assign and follow up ────────────────────────────────────────────────────

  async assign(kind: ReceivableKind, id: string, dto: AssignDto, userId: string) {
    if (!dto.userId && !dto.department) throw new BadRequestException('Choose a person or a department');
    const access = await this.access(userId);
    await this.assertCanSee(kind, id, access);
    const target = await this.targetOrThrow(kind, id);
    if (dto.userId) await this.assertAssignable(dto.userId);
    // A head who picks somebody keeps it with their department, so the other heads of the department still see it.
    const current = dto.department || access.readAll ? null : await this.latestAssignment(kind, id);
    const department = dto.department ?? (current?.assignedDepartment && access.heads.includes(current.assignedDepartment) ? current.assignedDepartment : null);

    await this.prisma.$transaction(async (tx) => {
      await tx.collectionFollowUp.create({
        data: {
          ...(kind === 'BILLED' ? { invoiceId: id } : { unbilledId: id }),
          type: CollectionNoteType.ASSIGNMENT,
          assignedUserId: dto.userId ?? null,
          assignedDepartment: department,
          notes: dto.note?.trim() || null,
          createdBy: userId,
        },
      });
      await this.audit.recordInTx(tx, {
        entityType: kind === 'BILLED' ? 'BILL' : 'UNBILLED_OUTSTANDING',
        entityId: id,
        action: 'RECEIVABLE_ASSIGNED',
        actorUserId: userId,
        newValue: { assignedUserId: dto.userId ?? null, department },
        reason: dto.note,
      });
    });

    if (dto.userId) {
      await this.notifyAssignee(dto.userId, kind, id, target.label);
    }
    if (dto.department) {
      // A department assignment goes to the people who run that department's bills. With nobody named, they pick someone.
      const heads = (await this.directory.usersWithPermission(HEAD_PERMISSION[dto.department])).filter((h) => h !== dto.userId);
      const named = dto.userId ? (await this.directory.displayNames([dto.userId])).get(dto.userId) : null;
      await this.prisma.notification.createMany({
        data: heads.map((recipientUserId) => ({
          recipientUserId,
          type: 'COLLECTION_DEPARTMENT_ASSIGNED',
          entityType: kind === 'BILLED' ? 'Invoice' : 'UnbilledOutstanding',
          entityId: id,
          action: kind === 'UNBILLED' ? '/finance/receivables?kind=NOT_BILLED' : '/finance/receivables',
          message: named ? `Your department was asked to follow up on ${target.label}. ${named} will handle it.` : `Please follow up on ${target.label}. Choose someone in your team to handle it.`,
        })),
      });
    }
    return this.get(kind, id, userId);
  }

  /** Record a contact. Allowed for anyone who can open the receivable. */
  async recordContact(kind: ReceivableKind, id: string, dto: RecordContactDto, userId: string) {
    await this.assertCanSee(kind, id, await this.access(userId));
    await this.targetOrThrow(kind, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.collectionFollowUp.create({
        data: {
          ...(kind === 'BILLED' ? { invoiceId: id } : { unbilledId: id }),
          type: CollectionNoteType.CONTACT,
          outcome: dto.outcome,
          notes: dto.notes?.trim() || null,
          nextFollowUpDate: dto.nextFollowUpDate ? new Date(dto.nextFollowUpDate) : null,
          createdBy: userId,
        },
      });
      await this.audit.recordInTx(tx, {
        entityType: kind === 'BILLED' ? 'BILL' : 'UNBILLED_OUTSTANDING',
        entityId: id,
        action: 'COLLECTION_CONTACT_RECORDED',
        actorUserId: userId,
        newValue: { outcome: dto.outcome, next: dto.nextFollowUpDate ?? null },
      });
    });
    return this.get(kind, id, userId);
  }

  /** Any student, for recording an unbilled amount (they may not have a bill yet). */
  async searchStudents(q: string) {
    const text = q.trim();
    if (text.length < 2) return [];
    const students = await this.prisma.student.findMany({
      where: {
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

  searchAssignees(q: string) {
    return this.directory.searchAssignees(q);
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  private async targetOrThrow(kind: ReceivableKind, id: string): Promise<{ label: string }> {
    if (kind === 'BILLED') {
      const b = await this.prisma.invoice.findFirst({
        where: { id, billType: { not: null }, status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] }, outstanding: { gt: 0 } },
        include: { student: { select: { firstName: true, lastName: true } } },
      });
      if (!b) throw new NotFoundException('That bill has nothing outstanding');
      return { label: `${b.businessId} (${[b.student.firstName, b.student.lastName].filter(Boolean).join(' ')}, ${b.outstanding.toFixed(2)} ${b.currency} owed)` };
    }
    const u = await this.prisma.unbilledOutstanding.findFirst({
      where: { id, status: UnbilledStatus.OPEN },
      include: { student: { select: { firstName: true, lastName: true } } },
    });
    if (!u) throw new NotFoundException('Unbilled amount not found or already closed');
    return { label: `${u.businessId} (${[u.student.firstName, u.student.lastName].filter(Boolean).join(' ')}, ${u.amount.toFixed(2)} ${u.currency} not billed yet)` };
  }

  private async assertAssignable(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { status: true } });
    if (!user || user.status !== 'ACTIVE') throw new BadRequestException('That person is not an active user');
    const { readAll, work } = await this.access(userId);
    if (!readAll && !work) throw new BadRequestException('That person cannot open receivables, so they cannot follow this up');
  }

  private async notifyAssignee(userId: string, kind: ReceivableKind | 'UNBILLED', id: string, label: string) {
    await this.prisma.notification.create({
      data: {
        recipientUserId: userId,
        type: 'COLLECTION_ASSIGNED',
        entityType: kind === 'BILLED' ? 'Invoice' : 'UnbilledOutstanding',
        entityId: id,
        action: kind === 'UNBILLED' ? '/finance/receivables?kind=NOT_BILLED' : '/finance/receivables',
        message: `You were asked to follow up on ${label}.`,
      },
    });
  }
}
