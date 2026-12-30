import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { BillSourceDepartment, Currency, InvoiceStatus, Prisma, UnbilledStatus } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RbacService } from '../../../common/rbac/rbac.service';
import { HeldClass, MentoringPaymentService } from '../../mentoring/mentoring-payment.service';
import { rateFromQuotation } from '../../mentoring/student-payment';
import { PricingService } from '../../pricing/pricing.service';

import { DirectoryService } from './directory.service';

const READ = 'finance.receivable.read';
const UNBILLED = 'finance.receivable.unbilled';

export interface ClassWithoutBillRow {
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
  estimate: { amount: string; currency: Currency; source: 'QUOTATION' | 'PRICE_LIST' } | null;
  /** An amount someone already recorded by hand for this student. */
  recorded: { id: string; businessId: string } | null;
}

interface Found extends ClassWithoutBillRow {
  uncoveredMinutes: number;
  exceptions: number;
  leadId: string;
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

/** What is missing and who has to act. A quotation sent before bills were automatic cannot be sent again, so its bill is made by hand. */
export function nextStep(quotation: { number: string; sentToFinance: boolean } | null, responsible: BillSourceDepartment): string {
  const who = responsible === BillSourceDepartment.SALES ? 'Sales' : 'The Mentor';
  if (!quotation) return `There is no quotation and no bill. ${who} needs to send a quotation to Finance.`;
  if (!quotation.sentToFinance) return `Quotation ${quotation.number} was made, but there is no bill. ${who} needs to send it to Finance.`;
  return `Finance already has quotation ${quotation.number}, but there is no bill. ${who} needs to make the bill.`;
}

/**
 * Students who are being taught although no bill was ever made for them: the sale or the quotation was never sent
 * to Finance. Worked out from the classes each time, so nobody has to report it. It never makes a bill.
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
  ) {}

  async list(userId: string): Promise<{ rows: ClassWithoutBillRow[]; canClear: boolean }> {
    const perms = await this.rbac.getPermissionsForUser(userId);
    if (!perms.has(READ)) throw new ForbiddenException('You cannot see students without a bill');
    const rows = (await this.find()).map(
      ({ uncoveredMinutes: _minutes, exceptions: _exceptions, leadId: _lead, activationId: _activation, salesOwnerId: _owner, mentorId: _mentor, ...row }) => row,
    );
    return { rows, canClear: perms.has(UNBILLED) };
  }

  /**
   * Finance decides the classes taken so far need no bill (a gift, or paid before this system). Kept as hours that
   * are not charged, so a class held later brings the student back.
   */
  async noBillNeeded(studentId: string, reason: string, userId: string): Promise<{ hours: string }> {
    const perms = await this.rbac.getPermissionsForUser(userId);
    if (!perms.has(READ) || !perms.has(UNBILLED)) throw new ForbiddenException('Only Finance can decide that no bill is needed');
    const text = reason.trim();
    if (!text) throw new BadRequestException('Say why no bill is needed');
    const [found] = await this.find([studentId]);
    if (!found) throw new NotFoundException('This student has no classes waiting for a bill');

    const hours = new Prisma.Decimal(found.uncoveredMinutes).div(60).toDecimalPlaces(2);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "students" WHERE "id" = ${studentId} FOR UPDATE`;
      // Someone else may have marked the same hours, or made the bill, in the meantime.
      const changed =
        (await tx.hourException.count({ where: { studentId } })) !== found.exceptions ||
        (await tx.invoice.count({ where: { studentId, status: { notIn: [InvoiceStatus.DRAFT, InvoiceStatus.VOIDED] } } })) > 0;
      if (changed) throw new BadRequestException('This student was just updated by someone else. Refresh the page.');
      await tx.hourException.create({ data: { studentId, hours, reason: text, createdBy: userId } });
      await this.audit.recordInTx(tx, {
        entityType: 'STUDENT',
        entityId: studentId,
        action: 'NO_BILL_NEEDED',
        actorUserId: userId,
        reason: text,
        newValue: { hours: hours.toFixed(2), classes: found.classes },
      });
    });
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
        for (const id of team) add(id, '/finance/receivables?kind=NO_BILL');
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
        lead: { select: { id: true, firstName: true, lastName: true, primaryPhone: true, assignedToUserId: true } },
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
        estimate: await this.estimate(quotation, classes, uncovered, requirements.filter((r) => r.studentId === s.id), s.lead.primaryPhone),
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

  /** The quoted price per hour, or the price list when every class's subject has a price. Never a guess. */
  private async estimate(
    quotation: (Parameters<typeof rateFromQuotation>[0] & { currency: string }) | null,
    classes: HeldClass[],
    uncovered: number,
    requirements: Array<{ subjectId: string; curriculumId: string; gradeId: string; grade: { sortOrder: number } }>,
    phone: string,
  ): Promise<ClassWithoutBillRow['estimate']> {
    const quoted = rateFromQuotation(quotation);
    if (quotation && quoted) return { amount: ((uncovered / 60) * quoted.rate).toFixed(2), currency: quotation.currency as Currency, source: 'QUOTATION' };

    const currency = (quotation?.currency as Currency | undefined) ?? (await this.pricing.currencyForPhone(phone));
    let total = 0;
    const rates = new Map<string, number>();
    for (const c of classes) {
      const r = requirements.find((x) => x.subjectId === c.subjectId);
      if (!r) return null;
      if (!rates.has(r.subjectId)) {
        try {
          rates.set(r.subjectId, (await this.pricing.resolveHourlyRate(r.curriculumId, r.grade.sortOrder, r.subjectId, r.gradeId, currency)).rate);
        } catch (err) {
          if (err instanceof NotFoundException) return null;
          throw err;
        }
      }
      total += (c.minutes / 60) * (rates.get(r.subjectId) as number);
    }
    const minutes = classes.reduce((sum, c) => sum + c.minutes, 0);
    // Hours already marked "no bill needed" come off in proportion.
    return { amount: ((total * uncovered) / minutes).toFixed(2), currency, source: 'PRICE_LIST' };
  }
}
