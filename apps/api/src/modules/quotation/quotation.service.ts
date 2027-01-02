import { Injectable, BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Currency, DemoStatus, Prisma } from '@prisma/client';

import { AuditService } from '../../common/audit/audit.service';
import { RequestUser } from '../../common/auth/decorators/current-user.decorator';
import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';
import { HeadCheck, needsHead, VERIFY_QUOTATION_PERMISSION } from '../../common/quotation-check';
import { AuthorizationService } from '../../common/rbac/authorization.service';
import { lockStudent } from '../finance/duplicate.util';
import { SendQuotationPaymentDto } from '../finance/income/dto/income.dto';
import { LAST_CONTACT } from '../finance/income/pending-payment';
import { QuotationPaymentService } from '../finance/income/quotation-payment.service';
import { assertMentorHoursFit, HoursChange, saveMentorHours } from '../mentoring/mentor-quotation-hours';
import { MentoringHandoverService, MONTHLY_HOURS_LOCKED_MESSAGE } from '../mentoring/mentoring-handover.service';
import { FAMILY_EXCEPTION_PERMISSION, familyHasFeeForAnotherChild } from '../mentoring/second-child';
import { AlertsService } from '../notification/alerts.service';
import { financeSettingCode, PricingService } from '../pricing/pricing.service';

import { compareRate, loadRates, PastRate } from './agreed-rates';
import { EditQuotationDto, GenerateQuotationDto, KnownRatesQueryDto } from './dto/quotation.dto';


const MIXED_CURRICULUM_GRADE_MESSAGE =
  'All subjects in a quotation must have the same curriculum and grade. Correct them, then try again.';

const missingFinance = (currency: Currency) =>
  `The ${currency} registration fee is not set. Add it in Pricing Settings before making a quotation in ${currency}.`;

const missingAccountDetails = (currency: Currency) =>
  `The ${currency} account details are not complete. Add them in Pricing Settings before making a quotation in ${currency}.`;

@Injectable()
export class QuotationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly idGenerator: IdGeneratorService,
    private readonly pricingService: PricingService,
    private readonly authzService: AuthorizationService,
    private readonly mentoringHandover: MentoringHandoverService,
    private readonly payments: QuotationPaymentService,
    private readonly alerts: AlertsService,
  ) {}

  /**
   * Once a student has been handed over to Mentoring, Sales may not change monthly hours (here, through a
   * quotation). The student's Mentor and the Mentoring Head may: the changes are returned for the caller to save. Supplying the hours that are already stored is not a change and is allowed, so quotations
   * can still be produced from the verified hours. Anything else is rejected, never silently ignored.
   * This is enforced on the server for both preview and generate; the web form is not relied upon.
   */
  private async hoursChangesAfterHandover(
    client: PrismaTxClient | PrismaService,
    studentId: string,
    subjectHours: GenerateQuotationDto['subjectHours'],
    userId: string,
  ): Promise<{ handedOver: boolean; changes: HoursChange[] }> {
    if (!(await this.mentoringHandover.isPastFirstSale(client, studentId))) return { handedOver: false, changes: [] };
    if (!subjectHours || subjectHours.length === 0) return { handedOver: true, changes: [] };

    const stored = await client.requirement.findMany({
      where: { studentId, removedAt: null },
      select: { subjectId: true, monthlyHours: true, hoursPeriod: true, subject: { select: { name: true } } },
    });
    const storedBySubject = new Map(stored.map((r) => [r.subjectId, r]));
    const changes: HoursChange[] = [];
    let hoursChanged = false;

    for (const sh of subjectHours) {
      const current = storedBySubject.get(sh.subjectId);
      if (!current) continue; // not this student's requirement: nothing would change
      const from = current.monthlyHours === null || current.monthlyHours === undefined ? null : Number(current.monthlyHours);
      const sameHours = from !== null && from.toFixed(2) === Number(sh.monthlyHours).toFixed(2);
      const period = sh.hoursPeriod ?? current.hoursPeriod;
      if (sameHours && period === current.hoursPeriod) continue;
      if (!sameHours) hoursChanged = true;
      changes.push({ subjectId: sh.subjectId, subjectName: current.subject?.name ?? 'This subject', from, fromPeriod: current.hoursPeriod, to: Number(sh.monthlyHours), period });
    }
    if (changes.length === 0) return { handedOver: true, changes };
    if (!(await this.canChangeHoursAfterHandover(client, studentId, userId))) {
      if (hoursChanged) throw new ForbiddenException(MONTHLY_HOURS_LOCKED_MESSAGE);
      return { handedOver: true, changes: [] }; // the same hours read another way: Sales writes nothing
    }
    return { handedOver: true, changes };
  }

  /** The student's assigned Mentor, or the Mentoring Head: the people who manage the student's subjects after handover. */
  private async canChangeHoursAfterHandover(client: PrismaTxClient | PrismaService, studentId: string, userId: string): Promise<boolean> {
    if (await this.isAssignedMentor(client, studentId, userId)) return true;
    return this.authzService.hasPermissions(userId, ['mentoring.student.read-all', 'mentoring.allocation.manage']);
  }

  /** Lead stages that may get a quotation (owner decision 2026-12-14). */
  public static readonly QUOTATION_LEAD_STATUSES: readonly string[] = ['DEMO_COMPLETED', 'NEGOTIATION', 'ENROLLED'];

  /** Earlier open stages, where a child with a completed demo may get one too (owner decision 2026-12-28). */
  public static readonly QUOTATION_AFTER_DEMO_LEAD_STATUSES: readonly string[] = ['NEW', 'CONTACTED', 'INTERESTED', 'DEMO_BOOKED', 'NURTURE', 'NO_RESPONSE'];

  public canGenerateQuotation(lead: { status: string }, hasCompletedDemo = false): boolean {
    return (
      QuotationService.QUOTATION_LEAD_STATUSES.includes(lead?.status) ||
      (hasCompletedDemo && QuotationService.QUOTATION_AFTER_DEMO_LEAD_STATUSES.includes(lead?.status))
    );
  }

  /**
   * Who may work on a student's quotations: the counsellor who owns the lead, anyone with lead.read-all
   * (Sales Head, CEO), and the student's assigned Mentor after handover (owner decision 2026-12-15).
   */
  async assertCanWorkOnStudent(
    client: PrismaTxClient | PrismaService,
    student: { id: string; lead?: { assignedToUserId?: string | null } | null },
    currentUser: RequestUser,
    message: string,
  ) {
    if (student.lead?.assignedToUserId && student.lead.assignedToUserId === currentUser.id) return;
    if (await this.authzService.hasPermissions(currentUser.id, ['lead.read-all'])) return;
    if (await this.isAssignedMentor(client, student.id, currentUser.id)) return;
    throw new ForbiddenException(message);
  }

  async isAssignedMentor(client: PrismaTxClient | PrismaService, studentId: string, userId: string): Promise<boolean> {
    const activation = await client.mentoringActivation.findFirst({
      where: { studentId, currentMentorUserId: userId, status: { not: 'CANCELLED' } },
      select: { id: true },
    });
    return activation !== null;
  }

  /**
   * Sales (anyone who can create quotations, the CEO included) sees every quotation.
   * Everyone else, Finance included, sees only those sent to Finance (owner decision 2026-12-14).
   */
  async canSeeAllQuotations(userId: string): Promise<boolean> {
    return this.authzService.hasPermissions(userId, ['quotation.create']);
  }

  /**
   * "Parent paid": creates the bill from the quotation and hands the payment to Finance to check (owner decision
   * 2026-12-22). Finance verifying that payment accepts the quotation and enrols the student.
   */
  async sendToFinance(quotationId: string, dto: SendQuotationPaymentDto, currentUser: RequestUser) {
    await this.assertMayHandle(quotationId, currentUser, 'You do not have permission to send this quotation to Finance');
    await this.payments.send(quotationId, dto, currentUser.id);
    return this.prisma.quotation.findUnique({ where: { id: quotationId }, include: QuotationService.LIST_INCLUDE });
  }

  /** Take back a quotation Finance returned, so a different one can be sent. */
  async withdraw(quotationId: string, reason: string, currentUser: RequestUser) {
    await this.assertMayHandle(quotationId, currentUser, 'You do not have permission to withdraw this quotation');
    await this.payments.withdraw(quotationId, reason.trim(), currentUser.id);
    return this.prisma.quotation.findUnique({ where: { id: quotationId }, include: QuotationService.LIST_INCLUDE });
  }

  private async assertMayHandle(quotationId: string, currentUser: RequestUser, message: string) {
    const quotation = await this.prisma.quotation.findUnique({ where: { id: quotationId }, include: { lead: true } });
    if (!quotation) throw new NotFoundException('Quotation not found');
    await this.assertCanWorkOnStudent(this.prisma, { id: quotation.studentId, lead: quotation.lead }, currentUser, message);
  }

  private static readonly LIST_INCLUDE = {
    lineItems: true,
    creator: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
    sentToFinanceBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
    financeAcceptedBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
    headCheckBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
    // The live bill made when it was sent: at most one.
    invoices: {
      where: { status: { not: 'VOIDED' } },
      select: { id: true, businessId: true, currency: true, total: true, amountPaid: true, outstanding: true, dueDate: true, status: true, sourceDepartment: true,
        // For the pending part: money already on its way, and what the parent said last.
        paymentSubmissions: { where: { verification: { in: ['PENDING_VERIFICATION', 'RETURNED'] } }, select: { verification: true, amountReceived: true } },
        collectionFollowUps: LAST_CONTACT,
      },
    },
  } satisfies Prisma.QuotationInclude;

  private static readonly CHECK_INCLUDE = {
    ...QuotationService.LIST_INCLUDE,
    student: { select: { id: true, businessId: true, firstName: true, lastName: true } },
    lead: { select: { id: true, businessId: true, firstName: true, lastName: true } },
  } satisfies Prisma.QuotationInclude;

  // ── Sales Head check (owner decision 2026-12-29) ────────────────────────────

  /** Quotations for the Sales Head: waiting ones oldest first, answered ones newest first. */
  async listForHead(state: HeadCheck) {
    const live = { sentToFinanceAt: null, lead: { isArchived: false } } satisfies Prisma.QuotationWhereInput;
    const where: Prisma.QuotationWhereInput = state === 'APPROVED' ? { headCheck: state } : { ...live, headCheck: state };
    const [rows, waiting] = await Promise.all([
      this.prisma.quotation.findMany({
        where,
        include: QuotationService.CHECK_INCLUDE,
        orderBy: state === 'PENDING' ? { updatedAt: 'asc' } : { headCheckAt: 'desc' },
        take: 200,
      }),
      this.prisma.quotation.count({ where: { ...live, headCheck: 'PENDING' } }),
    ]);
    return { rows, waiting };
  }

  /** A counsellor's own list: the leads they own now, newest first. No state gives all of them, older ones without a check too. */
  async listMine(userId: string, state?: HeadCheck) {
    const mine = { lead: { assignedToUserId: userId, isArchived: false } } satisfies Prisma.QuotationWhereInput;
    const [rows, waiting] = await Promise.all([
      this.prisma.quotation.findMany({
        where: { ...mine, ...(state && { headCheck: state }) },
        include: QuotationService.CHECK_INCLUDE,
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.quotation.count({ where: { ...mine, headCheck: 'PENDING', sentToFinanceAt: null } }),
    ]);
    return { rows, waiting };
  }

  async verify(id: string, version: string, currentUser: RequestUser) {
    return this.answer(id, version, currentUser, 'APPROVED', null);
  }

  /** Also for one already verified, as long as it is not with Finance: the Sales Head may change their mind. */
  async reject(id: string, version: string, reason: string, currentUser: RequestUser) {
    if (!reason.trim()) throw new BadRequestException('Say what must change.');
    return this.answer(id, version, currentUser, 'REJECTED', reason.trim());
  }

  private async answer(id: string, version: string, currentUser: RequestUser, headCheck: HeadCheck, reason: string | null) {
    const q = await this.prisma.$transaction(async (tx) => {
      const found = await this.lockUnsent(tx, id, version);
      if (!found.headCheck) throw new BadRequestException('This quotation does not need a check.');
      if (found.headCheck === headCheck) throw new ConflictException(headCheck === 'APPROVED' ? 'This quotation is already verified.' : 'This quotation is already rejected.');
      await tx.quotation.update({ where: { id }, data: { headCheck, headCheckReason: reason, headCheckAt: new Date(), headCheckById: currentUser.id } });
      await this.audit.recordInTx(tx, {
        entityType: 'Quotation', entityId: id, actorUserId: currentUser.id,
        action: headCheck === 'APPROVED' ? 'QUOTATION_VERIFIED' : 'QUOTATION_HEAD_REJECTED',
        ...(reason ? { reason } : {}),
      });
      return found;
    });
    const what = `${q.quotationNumber} for ${q.studentName}`;
    await this.tellSales(q, currentUser.id, headCheck === 'APPROVED'
      ? { type: 'QUOTATION_VERIFIED', message: `Quotation verified: ${what}. Press Parent paid once the family pays.` }
      : { type: 'QUOTATION_REJECTED', message: `Quotation rejected: ${what}. ${reason}` });
    return this.withDetails(id);
  }

  /** Locks the student, as sending does, so nobody verifies, changes and sends the same quotation at once. */
  private async lockUnsent(tx: PrismaTxClient, id: string, version: string) {
    const where = { id };
    const found = await tx.quotation.findUnique({ where, select: { studentId: true } });
    if (!found) throw new NotFoundException('Quotation not found');
    await lockStudent(tx, found.studentId);
    const q = await tx.quotation.findUniqueOrThrow({ where, include: { lineItems: true, lead: { select: { id: true, assignedToUserId: true } } } });
    if (q.sentToFinanceAt) throw new ConflictException('This quotation is already with Finance.');
    if (q.updatedAt.getTime() !== new Date(version).getTime()) throw new ConflictException('This quotation changed while you had it open. Refresh the page and check it again.');
    return q;
  }

  private withDetails(id: string) {
    return this.prisma.quotation.findUnique({ where: { id }, include: QuotationService.LIST_INCLUDE });
  }

  private async tellSales(q: { id: string; leadId: string; createdBy: string; studentId: string; lead: { assignedToUserId: string | null } }, actorUserId: string, alert: { type: string; message: string }) {
    await this.alerts.safely('quotation answer', async () => {
      // A Mentor cannot open the lead: their own quotation opens on the student's Payment tab.
      const mentored = await this.prisma.mentoringActivation.findFirst({ where: { studentId: q.studentId, currentMentorUserId: q.createdBy, status: { not: 'CANCELLED' } }, select: { id: true } });
      await this.alerts.deliver({
        ...alert, entityType: 'Quotation', entityId: q.id,
        action: mentored ? `/mentoring/students/${mentored.id}?tab=payment` : `/leads/${q.leadId}?tab=finance`,
        to: mentored ? [q.createdBy] : [q.createdBy, q.lead.assignedToUserId],
        except: actorUserId,
      });
    });
  }

  private async askHead(q: { id: string; quotationNumber: string; studentName: string; currency: string; totalAmountDue: unknown; rateChanged?: boolean; offerReason?: string | null }, actorUserId: string, corrected: boolean) {
    await this.alerts.safely('quotation to verify', async () => {
      const heads = await this.alerts.usersWithRole('SALES_HEAD');
      await this.alerts.deliver({
        type: 'QUOTATION_TO_VERIFY', entityType: 'Quotation', entityId: q.id, action: '/sales/quotations',
        message: `${corrected ? 'Corrected quotation' : 'New quotation'} to verify: ${q.quotationNumber} for ${q.studentName}, ${q.currency} ${Number(q.totalAmountDue).toFixed(2)}.${q.rateChanged ? ` The agreed rate changes: ${q.offerReason}` : ''}`,
        to: heads.length > 0 ? heads : await this.alerts.usersWithRole('CEO'),
        except: actorUserId,
      });
    });
  }

  /**
   * Changes a quotation that is not with Finance yet, keeping its number. What the Sales Head changes is verified at
   * once; what a counsellor changes (only before it is verified) goes back to the Sales Head.
   */
  async edit(id: string, dto: EditQuotationDto, currentUser: RequestUser) {
    const feeRemovedReason = this.feeReason(dto);
    const isHead = await this.authzService.hasPermissions(currentUser.id, [VERIFY_QUOTATION_PERMISSION]);
    const { before, after } = await this.prisma.$transaction(async (tx) => {
      const q = await this.lockUnsent(tx, id, dto.version);
      if (q.studentId !== dto.studentId) throw new BadRequestException('This quotation belongs to another student.');
      await this.assertCanWorkOnStudent(tx, { id: q.studentId, lead: q.lead }, currentUser, 'You do not have permission to change this quotation');
      if (!isHead && !needsHead(q)) throw new ForbiddenException('Only the Sales Head can change a verified quotation. Generate a new one instead.');
      await tx.$executeRaw`SELECT 1 FROM leads WHERE id = ${q.leadId} FOR UPDATE`;
      if (await this.mentoringHandover.isPastFirstSale(tx, q.studentId)) throw new BadRequestException('This student is with Mentoring now, so this quotation cannot be changed.');

      const calc = await this._calculateQuotation({ ...dto, currency: dto.currency ?? (q.currency as Currency) }, tx, currentUser.id, id);
      this.assertOfferExplained(calc, dto);
      await this.saveAgreedHours(tx, q.studentId, dto.subjectHours);
      await tx.quotationLineItem.deleteMany({ where: { quotationId: id } });
      const updated = await tx.quotation.update({
        where: { id },
        data: {
          ...this.priceData(calc, feeRemovedReason),
          quotationDate: new Date(),
          ...this.headCheckFor(isHead, currentUser.id),
          // Finance's or the sender's last answer was about the old version.
          financeDecision: null,
          financeDecisionReason: null,
          financeDecisionAt: null,
        },
        include: { lineItems: true },
      });
      await this.audit.recordInTx(tx, { entityType: 'Quotation', entityId: id, action: 'QUOTATION_CHANGED', actorUserId: currentUser.id, oldValue: q, newValue: updated });
      return { before: q, after: updated };
    });
    if (isHead) {
      const total = `${after.currency} ${Number(after.totalAmountDue).toFixed(2)}`;
      await this.tellSales(before, currentUser.id, {
        type: 'QUOTATION_VERIFIED',
        message: `The Sales Head changed and verified ${after.quotationNumber} for ${after.studentName}. It is now ${total}. Send the family the new PDF.`,
      });
    } else {
      await this.askHead(after, currentUser.id, true);
    }
    return this.withDetails(id);
  }

  private headCheckFor(isHead: boolean, userId: string) {
    return isHead
      ? { headCheck: 'APPROVED', headCheckReason: null, headCheckAt: new Date(), headCheckById: userId }
      : { headCheck: 'PENDING', headCheckReason: null, headCheckAt: null, headCheckById: null };
  }

  private feeReason(dto: GenerateQuotationDto): string | null {
    const reason = dto.removeFee ? dto.feeRemovedReason?.trim() || null : null;
    if (dto.removeFee && !reason) throw new BadRequestException('Say why the registration fee is removed.');
    return reason;
  }

  private async saveAgreedHours(tx: PrismaTxClient, studentId: string, subjectHours: GenerateQuotationDto['subjectHours']) {
    for (const sh of subjectHours ?? []) {
      await tx.requirement.updateMany({
        where: { studentId, subjectId: sh.subjectId },
        data: { monthlyHours: sh.monthlyHours, ...(sh.hoursPeriod ? { hoursPeriod: sh.hoursPeriod } : {}) },
      });
    }
  }

  /** Asked when a quotation is saved, not while the price is still being worked out. */
  private assertOfferExplained(calc: Awaited<ReturnType<QuotationService['_calculateQuotation']>>, dto: GenerateQuotationDto) {
    if (calc.newOffer && !dto.offerDuration) throw new BadRequestException('Choose how long the offer lasts: every month, or this quotation only.');
    if (calc.offerReason) return;
    if (calc.changedFrom.length > 0) throw new BadRequestException(`Say why the rate changes (${calc.changedFrom.join('; ')}).`);
    if (calc.newOffer) throw new BadRequestException('Say why this offer is given.');
  }

  /** What a quotation says: the same for a new one and a changed one. */
  private priceData(calc: Awaited<ReturnType<QuotationService['_calculateQuotation']>>, feeRemovedReason: string | null) {
    return {
      currency: calc.currency,
      parentName: calc.parentName,
      parentPhone: calc.parentPhone,
      parentEmail: calc.parentEmail,
      studentName: calc.student.firstName + (calc.student.lastName ? ' ' + calc.student.lastName : ''),
      curriculumName: calc.curriculumName,
      gradeName: calc.gradeName,
      quotationNotes: calc.quotationNotes || null,

      accountHolderName: calc.accountHolderName,
      bankName: calc.bankName,
      accountNumber: calc.accountNumber,
      iban: calc.iban,

      normalMonthlyTotal: calc.normalMonthlyTotal,
      // Null, not undefined: a change that takes the offer away must clear it.
      offerHourlyRate: calc.offerHourlyRate ?? null,
      offerMonthlyTotal: calc.offerMonthlyTotal,
      savingAmount: calc.savingAmount,
      savingPercentage: calc.savingPercentage,
      registrationFee: calc.registrationFee,
      feeRemovedReason,
      offerReason: calc.offerReason,
      rateChanged: calc.changedFrom.length > 0,
      totalAmountDue: calc.totalAmountDue,
      lineItems: { create: calc.lineItems },
    };
  }

  /** Quotations sent to Finance. Finance sees nothing else (owner decision 2026-12-14). Read only: the payment is what Finance checks. */
  async listForFinance(state: 'waiting' | 'returned' | 'accepted' | 'all' = 'waiting') {
    const open = { sentToFinanceAt: { not: null }, financeAcceptedAt: null } satisfies Prisma.QuotationWhereInput;
    const waitingWhere: Prisma.QuotationWhereInput = { ...open, financeDecision: null };
    const where: Prisma.QuotationWhereInput =
      state === 'waiting' ? waitingWhere
      : state === 'returned' ? { ...open, financeDecision: 'RETURNED' }
      : state === 'accepted' ? { sentToFinanceAt: { not: null }, financeAcceptedAt: { not: null } }
      : { sentToFinanceAt: { not: null } };
    const [rows, waiting] = await Promise.all([
      this.prisma.quotation.findMany({
        where,
        include: {
          ...QuotationService.LIST_INCLUDE,
          student: { select: { id: true, businessId: true, firstName: true, lastName: true } },
          lead: { select: { id: true, businessId: true, firstName: true, lastName: true } },
        },
        orderBy: { sentToFinanceAt: 'desc' },
        take: 200,
      }),
      this.prisma.quotation.count({ where: waitingWhere }),
    ]);
    return { rows, waiting };
  }

  /** What the Quotation Builder needs for one student, for people who cannot open the lead page (Mentors). */
  async builderFor(studentId: string, currentUser: RequestUser) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: {
        curriculum: true,
        grade: true,
        requirements: { where: { removedAt: null }, include: { subject: true, curriculum: true, grade: true } },
        lead: { select: { id: true, businessId: true, status: true, firstName: true, lastName: true, primaryPhone: true, email: true, assignedToUserId: true } },
      },
    });
    if (!student) throw new NotFoundException('Student not found');
    await this.assertCanWorkOnStudent(this.prisma, student, currentUser, 'You do not have permission to generate quotations for this student');
    const { lead, ...rest } = student;
    const { assignedToUserId: _owner, ...leadView } = lead;
    void _owner;
    return { student: rest, lead: leadView, handedOver: await this.mentoringHandover.isPastFirstSale(this.prisma, student.id) };
  }

  async knownRates(studentId: string, query: KnownRatesQueryDto, currentUser: RequestUser) {
    const student = await this.prisma.student.findUnique({ where: { id: studentId }, include: { lead: true } });
    if (!student) throw new NotFoundException('Student not found');
    await this.assertCanWorkOnStudent(this.prisma, student, currentUser, 'You do not have permission to view quotations for this student');
    return loadRates(this.prisma, student, query.currency ?? Currency.AED, query.quotationId);
  }

  async getQuotationsByStudent(studentId: string, currentUser: RequestUser) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: { lead: true },
    });
    if (!student) throw new NotFoundException('Student not found');

    await this.assertCanWorkOnStudent(this.prisma, student, currentUser, 'You do not have permission to view quotations for this student');

    const seeAll = await this.canSeeAllQuotations(currentUser.id);
    return this.prisma.quotation.findMany({
      where: seeAll ? { studentId } : { studentId, sentToFinanceAt: { not: null } },
      include: QuotationService.LIST_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  private snapshotParent(lead: { firstName?: string | null; lastName?: string | null; primaryPhone?: string | null; email?: string | null }) {
    const parentName = [lead.firstName, lead.lastName].filter(Boolean).join(' ').trim();
    return {
      parentName: parentName || 'Unknown',
      parentPhone: lead.primaryPhone || 'Unknown',
      parentEmail: lead.email || null,
    };
  }

  private resolveAuthoritativeCurriculumGrade(requirements: Array<{
    subjectId: string;
    curriculumId?: string | null;
    gradeId?: string | null;
    subject?: { name?: string };
    curriculum?: { name: string } | null;
    grade?: { name: string } | null;
  }>) {
    const combinations = new Map<string, { curriculumName: string; gradeName: string }>();

    for (const req of requirements) {
      if (!req.curriculumId || !req.gradeId || !req.curriculum || !req.grade) {
        throw new BadRequestException(
          `Add the curriculum and grade for ${req.subject?.name ?? 'this subject'} first, then make the quotation.`,
        );
      }

      const key = `${req.curriculumId}::${req.gradeId}`;
      combinations.set(key, {
        curriculumName: req.curriculum.name,
        gradeName: req.grade.name,
      });
    }

    if (combinations.size > 1) {
      throw new BadRequestException(MIXED_CURRICULUM_GRADE_MESSAGE);
    }

    const [header] = combinations.values();
    return header;
  }

  private async loadAuthoritativeFinanceSetting(tx: PrismaTxClient | PrismaService, currency: Currency) {
    const financeSetting = await tx.financeSetting.findUnique({
      where: { code: financeSettingCode(currency) },
    });

    if (!financeSetting && currency !== Currency.AED) {
      throw new BadRequestException(`${currency} quotations are not set up yet. Add the ${currency} registration fee and bank account in Settings, Pricing.`);
    }
    if (!financeSetting) {
      throw new BadRequestException(missingFinance(currency));
    }

    if (financeSetting.registrationFee === null || financeSetting.registrationFee === undefined) {
      throw new BadRequestException(missingFinance(currency));
    }

    if (financeSetting.currency !== currency) {
      throw new BadRequestException(`The price list is in ${currency}, so the quotation must be too.`);
    }

    const accountHolderName = financeSetting.accountHolderName?.trim();
    const bankName = financeSetting.bankName?.trim();
    const accountNumber = financeSetting.accountNumber?.trim();
    const iban = financeSetting.iban?.trim();

    if (!accountHolderName || !bankName || !accountNumber || !iban) {
      throw new BadRequestException(missingAccountDetails(currency));
    }

    return {
      registrationFee: Number(financeSetting.registrationFee),
      currency,
      accountHolderName,
      bankName,
      accountNumber,
      iban,
    };
  }

  /** Paid hours are the money paid divided by the quoted price, so a student who has a bill stays in its currency. */
  private async assertBilledCurrency(tx: PrismaTxClient | PrismaService, studentId: string, currency: Currency): Promise<void> {
    const billed = await tx.invoice.findMany({ where: { studentId, status: { not: 'VOIDED' } }, distinct: ['currency'], select: { currency: true } });
    if (billed.length === 1 && billed[0]!.currency !== currency) {
      throw new BadRequestException(`This student is billed in ${billed[0]!.currency}. Choose ${billed[0]!.currency} for the quotation.`);
    }
  }

  /** Only the Sales Head, only before the child is enrolled, and only when the family has the fee for another child. */
  private async mayRemoveFee(tx: PrismaTxClient | PrismaService, student: { id: string; leadId: string }, userId: string): Promise<boolean> {
    if (!(await this.authzService.hasPermissions(userId, [FAMILY_EXCEPTION_PERMISSION]))) return false;
    return familyHasFeeForAnotherChild(tx, student.leadId, student.id);
  }

  private async _calculateQuotation(dto: GenerateQuotationDto, tx: PrismaTxClient | PrismaService, userId: string, editingId?: string) {
    const currency = dto.currency ?? Currency.AED;
    const student = await tx.student.findUnique({
      where: { id: dto.studentId },
      include: {
        lead: true,
        demos: { where: { status: DemoStatus.COMPLETED }, take: 1, select: { id: true } },
        requirements: {
          where: { removedAt: null },
          include: { subject: true, curriculum: true, grade: true },
        },
      },
    });

    if (!student) throw new NotFoundException('Student not found');
    if (!student.lead) throw new BadRequestException('This student has no family record, so a quotation cannot be made.');

    // After handover the student is already enrolled and the registration fee is paid: Mentoring quotes
    // the monthly fee from the 2nd month on, whatever the lead stage, and never charges the fee again.
    // A student enrolled before any payment has not paid it yet, so that quotation is still the first sale.
    const handedOver = await this.mentoringHandover.isPastFirstSale(tx, student.id);
    if (!handedOver && !this.canGenerateQuotation(student.lead, (student.demos?.length ?? 0) > 0)) {
      throw new BadRequestException('Complete a demo for this child first, then make the quotation.');
    }

    await this.assertBilledCurrency(tx, student.id, currency);
    const financeSetting = await this.loadAuthoritativeFinanceSetting(tx, currency);

    if (student.requirements.length === 0) {
      throw new BadRequestException('Add a subject to this student first.');
    }

    const excluded = new Set(dto.excludedSubjectIds ?? []);
    const quoted = student.requirements.filter((r) => !excluded.has(r.subjectId));
    if (quoted.length === 0) {
      throw new BadRequestException('Keep at least one subject in the quotation.');
    }

    const header = this.resolveAuthoritativeCurriculumGrade(quoted);
    const parent = this.snapshotParent(student.lead);

    const known = await loadRates(tx, student, currency, editingId);
    const changedFrom: string[] = [];
    let newOffer = false;
    let keptOffer: PastRate | null = null;

    const lineItems = [];
    let totalMonthlyHours = 0;
    let normalMonthlyTotal = 0;
    let minNormalRate = Infinity;
    // An all-subjects offer wins; otherwise each subject may carry its own offer rate.
    const globalOffer = dto.offerHourlyRate || null;
    let offeredMonthlyTotal = 0;
    let anySubjectOffer = false;

    for (const req of quoted) {
      const override = dto.subjectHours?.find((sh) => sh.subjectId === req.subjectId);
      const hours = override ? Number(override.monthlyHours) : (req.monthlyHours ? Number(req.monthlyHours) : 0);

      if (!hours || hours <= 0) {
        throw new BadRequestException(`Enter the agreed hours for ${req.subject.name}.`);
      }

      const { rate: normalRate, source: pricingSource } = await this.pricingService.resolveHourlyRate(
        req.curriculumId,
        req.grade.sortOrder,
        req.subjectId,
        req.gradeId,
        tx,
        currency,
      );

      if (normalRate < minNormalRate) {
        minNormalRate = normalRate;
      }

      const subjectOffer = globalOffer ? null : (override?.offerHourlyRate || null);
      if (subjectOffer !== null && subjectOffer > normalRate) {
        throw new BadRequestException(
          `The offer rate for ${req.subject.name} (${subjectOffer}) cannot be more than its normal rate (${normalRate}).`,
        );
      }
      const appliedOfferRate = globalOffer || subjectOffer;

      const past = compareRate(known.subjects[req.subjectId], { normalRate, offer: appliedOfferRate }, handedOver);
      if (past.newOffer) newOffer = true;
      if (past.kept) keptOffer ??= past.agreed;
      if (past.changed) changedFrom.push(past.agreed ? `${req.subject.name}, agreed at ${currency} ${past.agreed.rate}` : req.subject.name);

      const monthlyAmount = hours * normalRate;
      const offerAmount = appliedOfferRate ? hours * appliedOfferRate : null;
      if (subjectOffer) anySubjectOffer = true;
      offeredMonthlyTotal += offerAmount ?? monthlyAmount;

      normalMonthlyTotal += monthlyAmount;
      totalMonthlyHours += hours;

      lineItems.push({
        subjectId: req.subjectId,
        subjectName: req.subject.name,
        curriculumName: req.curriculum.name,
        gradeName: req.grade.name,
        pricingSource,
        monthlyHours: hours,
        originalHourlyRate: normalRate,
        appliedOfferHourlyRate: appliedOfferRate || null,
        normalMonthlyAmount: monthlyAmount,
        offerMonthlyAmount: offerAmount,
        offerDuration: !appliedOfferRate ? null : past.kept ? 'EVERY_MONTH' : (dto.offerDuration ?? null),
      });
    }

    if (dto.offerHourlyRate !== undefined && dto.offerHourlyRate !== null) {
      if (dto.offerHourlyRate <= 0) {
        throw new BadRequestException('The offer rate must be more than 0.');
      }
      if (dto.offerHourlyRate > minNormalRate) {
        throw new BadRequestException(
          `The offer rate (${dto.offerHourlyRate}) cannot be more than the lowest normal rate (${minNormalRate}).`,
        );
      }
    }

    const offerMonthlyTotal = globalOffer
      ? totalMonthlyHours * globalOffer
      : anySubjectOffer
        ? offeredMonthlyTotal
        : null;
    const finalMonthly = offerMonthlyTotal !== null ? offerMonthlyTotal : normalMonthlyTotal;
    const savingAmount = offerMonthlyTotal !== null ? normalMonthlyTotal - offerMonthlyTotal : 0;
    const savingPercentage = offerMonthlyTotal !== null ? (savingAmount / normalMonthlyTotal) * 100 : 0;

    const canRemoveFee = !handedOver && (await this.mayRemoveFee(tx, student, userId));
    if (dto.removeFee && !canRemoveFee) {
      throw new BadRequestException('Only the Sales Head can remove the registration fee, and only for another child of the same family.');
    }
    const registrationFee = handedOver || dto.removeFee ? 0 : financeSetting.registrationFee;
    const totalAmountDue = finalMonthly + registrationFee;

    return {
      student,
      currency,
      registrationFee,
      canRemoveFee,
      accountHolderName: financeSetting.accountHolderName,
      bankName: financeSetting.bankName,
      accountNumber: financeSetting.accountNumber,
      iban: financeSetting.iban,
      parentName: parent.parentName,
      parentPhone: parent.parentPhone,
      parentEmail: parent.parentEmail,
      curriculumName: header.curriculumName,
      gradeName: header.gradeName,
      normalMonthlyTotal,
      offerHourlyRate: dto.offerHourlyRate,
      offerMonthlyTotal,
      savingAmount,
      savingPercentage,
      totalAmountDue,
      quotationNotes: dto.quotationNotes,
      changedFrom,
      newOffer,
      // A rate that simply goes on keeps the reason it was given for.
      offerReason: newOffer || changedFrom.length > 0 ? dto.offerReason?.trim() || null : (keptOffer?.reason ?? null),
      lineItems,
    };
  }

  async previewQuotation(dto: GenerateQuotationDto, currentUser: RequestUser) {
    const studentCheck = await this.prisma.student.findUnique({
      where: { id: dto.studentId },
      include: { lead: true },
    });
    if (!studentCheck) throw new NotFoundException('Student not found');

    await this.assertCanWorkOnStudent(this.prisma, studentCheck, currentUser, 'You do not have permission to view quotations for this student');

    const { changes } = await this.hoursChangesAfterHandover(this.prisma, dto.studentId, dto.subjectHours, currentUser.id);
    const overTimetable = changes.length > 0 ? (await assertMentorHoursFit(this.prisma, dto.studentId, changes)).overTimetable : [];

    const result = await this._calculateQuotation(dto, this.prisma, currentUser.id, dto.editingId);
    const { student: _student, ...preview } = result;
    void _student;
    return { ...preview, overTimetable };
  }

  async generateQuotation(dto: GenerateQuotationDto, currentUser: RequestUser) {
    const feeRemovedReason = this.feeReason(dto);
    const isHead = await this.authzService.hasPermissions(currentUser.id, [VERIFY_QUOTATION_PERMISSION]);
    const created = await this.prisma.$transaction(async (tx) => {
      const studentCheck = await tx.student.findUnique({
        where: { id: dto.studentId },
        include: { lead: true },
      });
      if (!studentCheck) throw new NotFoundException('Student not found');

      await this.assertCanWorkOnStudent(tx, studentCheck, currentUser, 'You do not have permission to generate quotations for this student');

      // Serialise with a concurrent handover for this lead, then apply the Mentoring rule before any write.
      await tx.$executeRaw`SELECT 1 FROM leads WHERE id = ${studentCheck.leadId} FOR UPDATE`;
      const { handedOver, changes } = await this.hoursChangesAfterHandover(tx, studentCheck.id, dto.subjectHours, currentUser.id);

      const calc = await this._calculateQuotation(dto, tx, currentUser.id);
      this.assertOfferExplained(calc, dto);

      // After handover only the Mentor or the Mentoring Head gets here with a change; it becomes the student's agreed hours.
      if (changes.length > 0) await saveMentorHours(tx, this.audit, studentCheck.id, changes, currentUser.id);
      if (!handedOver) await this.saveAgreedHours(tx, studentCheck.id, dto.subjectHours);

      const quotationNumber = await this.idGenerator.nextIdInTx(tx, 'QUO');

      const quotation = await tx.quotation.create({
        data: {
          quotationNumber,
          studentId: calc.student.id,
          leadId: calc.student.leadId,
          quotationDate: new Date(),
          status: 'GENERATED',
          ...this.priceData(calc, feeRemovedReason),
          createdBy: currentUser.id,
          // After enrolment the Mentor quotes and the Sales Head looks only at a change of the agreed rate.
          ...(handedOver && calc.changedFrom.length === 0 ? {} : this.headCheckFor(isHead, currentUser.id)),
        },
        include: { lineItems: true },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'Quotation',
        entityId: quotation.id,
        action: 'GENERATED',
        actorUserId: currentUser.id,
        newValue: quotation,
      });

      return quotation;
    });
    if (created?.headCheck === 'PENDING') await this.askHead(created, currentUser.id, false);
    return created;
  }
}
