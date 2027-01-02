import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { BillSourceDepartment, Currency, InvoiceStatus, Prisma, UnbilledStatus } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RbacService } from '../../../common/rbac/rbac.service';
import { HeldClass, MentoringPaymentService } from '../../mentoring/mentoring-payment.service';
import { rateFromQuotation } from '../../mentoring/student-payment';
import { PricingService } from '../../pricing/pricing.service';

import { DirectoryService } from './directory.service';
import { ReceivableAccess, ownStudents, receivableAccess } from './receivable-scope';
import { StudentAccountsService } from './student-accounts.service';

const READ = 'finance.receivable.read';
const UNBILLED = 'finance.receivable.unbilled';
const EXCEPTION = 'finance.hours-exception.create';

export interface ClassWithoutBillRow {
  /** NO_BILL: no bill was ever made. OVER_BILL: there are bills, but more hours were taken than they cover. */
  why: 'NO_BILL' | 'OVER_BILL';
  /** OVER_BILL only. */
  billedHours: string | null;
  takenHours: string | null;
  leadId: string;
  /** Whether this person may decide that no bill is needed. */
  canClear: boolean;
  student: { id: string; businessId: string; name: string };
  parentName: string | null;
  firstClass: string;
  lastClass: string;
  classes: number;
  verifiedClasses: number;
  /** Class time taken that no bill and no "no bill needed" covers. */
  hours: string;
  /** Sales makes the first bill. A Mentor is responsible only when the student's cancelled bill was theirs. */
  responsible: BillSourceDepartment;
  salesOwner: string | null;
  mentor: string | null;
  quotation: { number: string; sentToFinance: boolean } | null;
  /** A guide only: never added to what is owed. Null when no price is known. */
  estimate: { amount: string; currency: Currency; source: 'BILL' | 'QUOTATION' | 'PRICE_LIST' } | null;
  /** An amount someone already recorded by hand for this student. */
  recorded: { id: string; businessId: string } | null;
}

interface Found extends Omit<ClassWithoutBillRow, 'canClear'> {
  /** Live bills when the row was worked out. */
  bills: number;
  uncoveredMinutes: number;
  exceptions: number;
  activationId: string | null;
  salesOwnerId: string | null;
  mentorId: string | null;
}

/** Hours are stored to two decimals, so one hour and twenty minutes comes back a few seconds short. */
const ROUNDING_MINUTES = 1;

/** Class minutes not marked as "no bill needed" yet. */
export function uncoveredMinutes(classes: ReadonlyArray<{ minutes: number }>, exceptionHours: number): number {
  const left = classes.reduce((sum, c) => sum + c.minutes, 0) - exceptionHours * 60;
  return left <= ROUNDING_MINUTES ? 0 : left;
}

/** The classes after the covered hours ran out, oldest first. The one that crosses the line counts too. */
export function classesBeyond<T extends { date: string; minutes: number }>(classes: readonly T[], coveredMinutes: number): T[] {
  let taken = 0;
  return [...classes].sort((a, b) => a.date.localeCompare(b.date)).filter((c) => (taken += c.minutes) > coveredMinutes + ROUNDING_MINUTES);
}

/** What is missing and who has to act. A quotation sent before bills were automatic cannot be sent again, so its bill is made by hand. */
export function nextStep(quotation: { number: string; sentToFinance: boolean } | null, responsible: BillSourceDepartment): string {
  const who = responsible === BillSourceDepartment.SALES ? 'Sales' : 'The Mentor';
  if (!quotation) return `There is no quotation and no bill. ${who} needs to send a quotation to Finance.`;
  if (!quotation.sentToFinance) return `Quotation ${quotation.number} was made, but there is no bill. ${who} needs to send it to Finance.`;
  return `Finance already has quotation ${quotation.number}, but there is no bill. ${who} needs to make the bill.`;
}

/**
 * Students who are being taught without a bill: none was ever made for them, or they took more hours than their bills
 * cover. Worked out from the classes each time, so nobody has to report it. It never makes a bill.
 */
@Injectable()
export class ClassesWithoutBillService {
  private readonly logger = new Logger(ClassesWithoutBillService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rbac: RbacService,
    private readonly directory: DirectoryService,
    private readonly mentoring: MentoringPaymentService,
    private readonly pricing: PricingService,
    private readonly accounts: StudentAccountsService,
  ) {}

  async list(userId: string): Promise<{ rows: ClassWithoutBillRow[] }> {
    const perms = await this.rbac.getPermissionsForUser(userId);
    const access = receivableAccess(userId, perms);
    if (!access.readAll && !access.work) throw new ForbiddenException('You cannot see students without a bill');
    const found = await this.seenBy(access);
    return {
      rows: found.map(({ uncoveredMinutes: _minutes, exceptions: _exceptions, bills: _bills, activationId: _activation, salesOwnerId: _owner, mentorId: _mentor, ...row }) => ({ ...row, canClear: this.mayClear(row.why, perms) })),
    };
  }

  private mayClear(why: ClassWithoutBillRow['why'], perms: ReadonlySet<string>): boolean {
    return why === 'OVER_BILL' ? perms.has(EXCEPTION) : perms.has(READ) && perms.has(UNBILLED);
  }

  /** Finance sees every student; Sales and Mentors their own; a department head also those their department has to bill. */
  private async seenBy(access: ReceivableAccess, only?: string[]): Promise<Found[]> {
    const mine = (f: Found) => f.salesOwnerId === access.userId || f.mentorId === access.userId || access.heads.includes(f.responsible);
    const own = access.readAll || access.heads.length > 0
      ? only
      : (await this.prisma.student.findMany({ where: { AND: [ownStudents(access.userId), only ? { id: { in: only } } : {}] }, select: { id: true } })).map((s) => s.id);
    const found = (await Promise.all([this.find(own), this.findOver(own)])).flat();
    return (access.readAll ? found : found.filter(mine)).sort((a, b) => a.firstClass.localeCompare(b.firstClass) || a.student.name.localeCompare(b.student.name));
  }

  /**
   * Finance decides the classes taken so far need no bill (a gift, or paid before this system). Kept as hours that
   * are not charged, so a class held later brings the student back.
   */
  async noBillNeeded(studentId: string, reason: string, userId: string): Promise<{ hours: string }> {
    const perms = await this.rbac.getPermissionsForUser(userId);
    if (!this.mayClear('NO_BILL', perms) && !this.mayClear('OVER_BILL', perms)) throw new ForbiddenException('Only Finance can decide that no bill is needed');
    const text = reason.trim();
    if (!text) throw new BadRequestException('Say why no bill is needed');
    const [found] = await this.seenBy(receivableAccess(userId, perms), [studentId]);
    if (!found) throw new NotFoundException('This student has no classes waiting for a bill');
    if (!this.mayClear(found.why, perms)) throw new ForbiddenException(found.why === 'OVER_BILL' ? 'Only the Academic Head or the CEO can decide that extra hours are not charged' : 'Only Finance can decide that no bill is needed');

    const hours = new Prisma.Decimal(found.uncoveredMinutes).div(60).toDecimalPlaces(2);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "students" WHERE "id" = ${studentId} FOR UPDATE`;
      // Someone else may have marked the same hours, or made the bill, in the meantime.
      const changed =
        (await tx.hourException.count({ where: { studentId } })) !== found.exceptions ||
        (await tx.invoice.count({ where: { studentId, status: { notIn: [InvoiceStatus.DRAFT, InvoiceStatus.VOIDED] } } })) !== found.bills;
      if (changed) throw new BadRequestException('This student was just updated by someone else. Refresh the page.');
      await tx.hourException.create({ data: { studentId, hours, reason: text, createdBy: userId } });
      await this.audit.recordInTx(tx, {
        entityType: 'STUDENT',
        entityId: studentId,
        action: found.why === 'OVER_BILL' ? 'HOURS_EXCEPTION_RECORDED' : 'NO_BILL_NEEDED',
        actorUserId: userId,
        reason: text,
        newValue: { hours: hours.toFixed(2), classes: found.classes },
      });
    });
    if (found.why === 'OVER_BILL') await this.accounts.evaluate(studentId);
    return { hours: hours.toFixed(2) };
  }

  /** Hourly. Everyone who can act hears about a student once, and again only if classes go on after "no bill needed". */
  async alertAll(now: Date = new Date()): Promise<{ sent: number }> {
    const found = await this.find(undefined, now);
    if (found.length === 0) return { sent: 0 };
    const [finance, alerted, salesHeads, academicHeads] = await Promise.all([
      this.directory.usersWithPermission(READ),
      this.directory.usersWithPermission('finance.hours-alert.receive'),
      this.directory.usersWithPermission('finance.bill.read.sales'),
      this.directory.usersWithPermission('finance.bill.read.academics'),
    ]);
    // Those who both see receivables and get hour alerts are the working Finance team.
    const team = finance.filter((id) => alerted.includes(id));
    let sent = 0;
    for (const f of found) {
      try {
        const heads = f.responsible === BillSourceDepartment.SALES ? salesHeads : academicHeads;
        // Each person gets the page they can open. The first match wins for someone with two jobs.
        const links = new Map<string, string>();
        const add = (id: string | null, action: string) => {
          if (id && !links.has(id)) links.set(id, action);
        };
        for (const id of team) add(id, '/finance/receivables?kind=NOT_BILLED');
        add(f.salesOwnerId, `/leads/${f.leadId}`);
        if (f.activationId) add(f.mentorId, `/mentoring/students/${f.activationId}?tab=payment`);
        for (const id of heads) add(id, f.responsible === BillSourceDepartment.SALES ? `/leads/${f.leadId}` : `/finance/students/${f.student.id}`);

        const { count } = await this.prisma.notification.createMany({
          data: [...links].map(([recipientUserId, action]) => ({
            recipientUserId,
            type: 'CLASSES_WITHOUT_BILL',
            entityType: 'Student',
            entityId: f.student.id,
            action,
            message: `Classes started for ${f.student.name} (${f.student.businessId}). ${nextStep(f.quotation, f.responsible)}`,
            dedupeKey: `classes-no-bill:${f.student.id}:${f.exceptions}:${recipientUserId}`,
          })),
          skipDuplicates: true,
        });
        sent += count;
      } catch (err) {
        this.logger.error(`No-bill alert for ${f.student.businessId} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return { sent };
  }

  // ── Working it out ──────────────────────────────────────────────────────────

  private async find(only?: string[], now: Date = new Date()): Promise<Found[]> {
    // Regular classes: a verified class record the student attended. A Mentoring class also makes such a record, so those are left out.
    const regular = await this.prisma.$queryRaw<Array<{ studentId: string; date: string; minutes: number }>>`
      SELECT sa."student_id" AS "studentId",
             to_char(tcr."scheduled_start", 'YYYY-MM-DD') AS "date",
             COALESCE(tcr."worked_minutes", EXTRACT(EPOCH FROM (tcr."scheduled_end" - tcr."scheduled_start")) / 60)::float8 AS "minutes"
      FROM "student_attendances" sa
      JOIN "tutor_class_records" tcr ON tcr."id" = sa."tutor_class_record_id"
      WHERE tcr."status" = 'VERIFIED' AND sa."status" IN ('PRESENT', 'LATE')
        AND NOT EXISTS (SELECT 1 FROM "mentoring_class_sessions" mcs WHERE mcs."id" = tcr."session_id")
        AND NOT EXISTS (SELECT 1 FROM "invoices" i WHERE i."student_id" = sa."student_id" AND i."status" NOT IN ('DRAFT', 'VOIDED'))`;

    const students = await this.prisma.student.findMany({
      where: {
        ...(only ? { id: { in: only } } : {}),
        invoices: { none: { status: { notIn: [InvoiceStatus.DRAFT, InvoiceStatus.VOIDED] } } },
        OR: [{ mentoringActivation: { isNot: null } }, { id: { in: [...new Set(regular.map((r) => r.studentId))] } }],
      },
      select: {
        id: true,
        businessId: true,
        firstName: true,
        lastName: true,
        lead: { select: { id: true, firstName: true, lastName: true, assignedToUserId: true } },
        mentoringActivation: { select: { id: true, status: true, createdAt: true, currentMentorUserId: true } },
        hourExceptions: { select: { hours: true } },
        invoices: { where: { status: InvoiceStatus.VOIDED }, orderBy: { createdAt: 'desc' }, take: 1, select: { sourceDepartment: true } },
        unbilledOutstanding: { where: { status: UnbilledStatus.OPEN }, take: 1, select: { id: true, businessId: true } },
      },
    });
    if (students.length === 0) return [];

    const held = await this.mentoring.heldClasses(students.flatMap((s) => (s.mentoringActivation ? [s.mentoringActivation] : [])), now);
    const taught = students
      .map((s) => {
        const classes: HeldClass[] = [
          ...((s.mentoringActivation && held.get(s.mentoringActivation.id)) ?? []),
          ...regular.filter((r) => r.studentId === s.id).map((r) => ({ date: r.date, minutes: r.minutes, subjectId: null, verified: true })),
        ].sort((a, b) => a.date.localeCompare(b.date));
        return { s, classes, uncovered: uncoveredMinutes(classes, s.hourExceptions.reduce((sum, e) => sum + Number(e.hours), 0)) };
      })
      .filter((t) => t.uncovered > 0);
    if (taught.length === 0) return [];

    const ids = taught.map((t) => t.s.id);
    const [quotations, requirements, names] = await Promise.all([
      this.prisma.quotation.findMany({ where: { studentId: { in: ids }, status: 'GENERATED' }, include: { lineItems: true }, orderBy: { createdAt: 'desc' } }),
      this.prisma.requirement.findMany({ where: { studentId: { in: ids } }, include: { grade: { select: { sortOrder: true } } } }),
      this.directory.displayNames(taught.flatMap((t) => [t.s.lead.assignedToUserId, t.s.mentoringActivation?.currentMentorUserId]).filter((id): id is string => !!id)),
    ]);

    const rows: Found[] = [];
    for (const { s, classes, uncovered } of taught) {
      // The one Finance has seen says most about what was agreed; otherwise the newest.
      const own = quotations.filter((q) => q.studentId === s.id);
      const quotation = own.find((q) => q.sentToFinanceAt) ?? own[0] ?? null;
      const activation = s.mentoringActivation?.status === 'CANCELLED' ? null : s.mentoringActivation;
      rows.push({
        why: 'NO_BILL',
        bills: 0,
        billedHours: null,
        takenHours: null,
        student: { id: s.id, businessId: s.businessId, name: [s.firstName, s.lastName].filter(Boolean).join(' ') },
        parentName: [s.lead.firstName, s.lead.lastName].filter(Boolean).join(' ') || null,
        firstClass: classes[0].date,
        lastClass: classes[classes.length - 1].date,
        classes: classes.length,
        verifiedClasses: classes.filter((c) => c.verified).length,
        hours: (uncovered / 60).toFixed(2),
        responsible: s.invoices[0]?.sourceDepartment ?? BillSourceDepartment.SALES,
        salesOwner: names.get(s.lead.assignedToUserId ?? '') ?? null,
        mentor: names.get(activation?.currentMentorUserId ?? '') ?? null,
        quotation: quotation ? { number: quotation.quotationNumber, sentToFinance: !!quotation.sentToFinanceAt } : null,
        estimate: await this.estimate(quotation, classes, uncovered, requirements.filter((r) => r.studentId === s.id)),
        recorded: s.unbilledOutstanding[0] ?? null,
        uncoveredMinutes: uncovered,
        exceptions: s.hourExceptions.length,
        leadId: s.lead.id,
        activationId: activation?.id ?? null,
        salesOwnerId: s.lead.assignedToUserId,
        mentorId: activation?.currentMentorUserId ?? null,
      });
    }
    return rows.sort((a, b) => a.firstClass.localeCompare(b.firstClass) || a.student.name.localeCompare(b.student.name));
  }

  /** Students with bills who took more hours than those cover. Classes held but not verified yet count too, as the Mentor may not have noticed. */
  private async findOver(only?: string[], now: Date = new Date()): Promise<Found[]> {
    const billed = await this.accounts.billedHours(only);
    if (billed.size === 0) return [];
    const ids = [...billed.keys()];
    const [students, regular, quotations] = await Promise.all([
      this.prisma.student.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          businessId: true,
          firstName: true,
          lastName: true,
          lead: { select: { id: true, firstName: true, lastName: true, assignedToUserId: true } },
          mentoringActivation: { select: { id: true, status: true, createdAt: true, currentMentorUserId: true } },
          hourExceptions: { select: { id: true } },
          _count: { select: { invoices: { where: { status: { notIn: [InvoiceStatus.DRAFT, InvoiceStatus.VOIDED] } } } } },
          invoices: {
            where: { billType: { not: null }, hoursPurchased: { gt: 0 }, status: { notIn: [InvoiceStatus.DRAFT, InvoiceStatus.VOIDED] } },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { total: true, hoursPurchased: true, currency: true, lineItems: { where: { type: 'REGISTRATION_FEE' }, select: { totalAmount: true } } },
          },
          unbilledOutstanding: { where: { status: UnbilledStatus.OPEN }, take: 1, select: { id: true, businessId: true } },
        },
      }),
      this.prisma.$queryRaw<Array<{ studentId: string; date: string; minutes: number }>>`
        SELECT sa."student_id" AS "studentId",
               to_char(tcr."scheduled_start", 'YYYY-MM-DD') AS "date",
               COALESCE(
                 tcr."worked_minutes",
                 EXTRACT(EPOCH FROM (tcr."actual_end" - tcr."actual_start")) / 60,
                 EXTRACT(EPOCH FROM (tcr."scheduled_end" - tcr."scheduled_start")) / 60
               )::float8 AS "minutes"
        FROM "student_attendances" sa
        JOIN "tutor_class_records" tcr ON tcr."id" = sa."tutor_class_record_id"
        WHERE tcr."status" = 'VERIFIED' AND sa."status" IN ('PRESENT', 'LATE') AND sa."student_id" IN (${Prisma.join(ids)})
          AND NOT EXISTS (SELECT 1 FROM "mentoring_class_sessions" mcs WHERE mcs."id" = tcr."session_id")`,
      this.prisma.quotation.findMany({ where: { studentId: { in: ids }, status: 'GENERATED' }, include: { lineItems: true }, orderBy: { createdAt: 'desc' } }),
    ]);
    const held = await this.mentoring.heldClasses(students.flatMap((s) => (s.mentoringActivation ? [s.mentoringActivation] : [])), now);
    const names = await this.directory.displayNames(students.flatMap((s) => [s.lead.assignedToUserId, s.mentoringActivation?.currentMentorUserId]).filter((id): id is string => !!id));

    const rows: Found[] = [];
    for (const s of students) {
      const h = billed.get(s.id);
      if (!h) continue;
      const classes = [
        ...((s.mentoringActivation && held.get(s.mentoringActivation.id)) ?? []),
        ...regular.filter((r) => r.studentId === s.id).map((r) => ({ date: r.date, minutes: r.minutes, verified: true })),
      ];
      const covered = h.purchased.add(h.exceptionHours).toNumber();
      const over = uncoveredMinutes(classes, covered);
      const beyond = classesBeyond(classes, covered * 60);
      if (over <= 0 || beyond.length === 0) continue;
      const hours = new Prisma.Decimal(over).div(60).toDecimalPlaces(2);
      const taken = new Prisma.Decimal(classes.reduce((sum, c) => sum + c.minutes, 0)).div(60);
      const activation = s.mentoringActivation?.status === 'CANCELLED' ? null : s.mentoringActivation;
      const quotation = quotations.find((q) => q.studentId === s.id) ?? null;
      const quoted = rateFromQuotation(quotation);
      const bill = s.invoices[0];
      const perHour = bill?.hoursPurchased ? bill.lineItems.reduce((sum, l) => sum.sub(l.totalAmount), bill.total).div(bill.hoursPurchased) : null;
      rows.push({
        why: 'OVER_BILL',
        bills: s._count.invoices,
        billedHours: h.purchased.toFixed(2),
        takenHours: taken.toFixed(2),
        student: { id: s.id, businessId: s.businessId, name: [s.firstName, s.lastName].filter(Boolean).join(' ') },
        parentName: [s.lead.firstName, s.lead.lastName].filter(Boolean).join(' ') || null,
        firstClass: beyond[0].date,
        lastClass: beyond[beyond.length - 1].date,
        classes: beyond.length,
        verifiedClasses: beyond.filter((c) => c.verified).length,
        hours: hours.toFixed(2),
        // Once a student has a Mentor, the Mentor makes the next bill.
        responsible: activation?.currentMentorUserId ? BillSourceDepartment.ACADEMICS : BillSourceDepartment.SALES,
        salesOwner: names.get(s.lead.assignedToUserId ?? '') ?? null,
        mentor: names.get(activation?.currentMentorUserId ?? '') ?? null,
        quotation: null,
        estimate: bill && perHour?.gt(0)
          ? { amount: perHour.mul(hours).toFixed(2), currency: bill.currency, source: 'BILL' }
          : quotation && quoted
            ? { amount: hours.mul(quoted.rate).toFixed(2), currency: quotation.currency as Currency, source: 'QUOTATION' }
            : null,
        recorded: s.unbilledOutstanding[0] ?? null,
        uncoveredMinutes: over,
        exceptions: s.hourExceptions.length,
        leadId: s.lead.id,
        activationId: activation?.id ?? null,
        salesOwnerId: s.lead.assignedToUserId,
        mentorId: activation?.currentMentorUserId ?? null,
      });
    }
    return rows;
  }

  /** The quoted price per hour, or the price list when every class's subject has a price. Never a guess. */
  private async estimate(
    quotation: (Parameters<typeof rateFromQuotation>[0] & { currency: string }) | null,
    classes: HeldClass[],
    uncovered: number,
    requirements: Array<{ subjectId: string; curriculumId: string; gradeId: string; grade: { sortOrder: number } }>,
  ): Promise<ClassWithoutBillRow['estimate']> {
    const quoted = rateFromQuotation(quotation);
    if (quotation && quoted) return { amount: ((uncovered / 60) * quoted.rate).toFixed(2), currency: quotation.currency as Currency, source: 'QUOTATION' };

    let total = 0;
    const rates = new Map<string, number>();
    for (const c of classes) {
      const r = requirements.find((x) => x.subjectId === c.subjectId);
      if (!r) return null;
      if (!rates.has(r.subjectId)) {
        try {
          rates.set(r.subjectId, (await this.pricing.resolveHourlyRate(r.curriculumId, r.grade.sortOrder, r.subjectId, r.gradeId)).rate);
        } catch (err) {
          if (err instanceof NotFoundException) return null;
          throw err;
        }
      }
      total += (c.minutes / 60) * (rates.get(r.subjectId) as number);
    }
    const minutes = classes.reduce((sum, c) => sum + c.minutes, 0);
    // Hours already marked "no bill needed" come off in proportion.
    return { amount: ((total * uncovered) / minutes).toFixed(2), currency: Currency.AED, source: 'PRICE_LIST' };
  }
}
