import { Injectable, BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { AuditService } from '../../common/audit/audit.service';
import { RequestUser } from '../../common/auth/decorators/current-user.decorator';
import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';
import { AuthorizationService } from '../../common/rbac/authorization.service';
import { assertMentorHoursFit, HoursChange, saveMentorHours } from '../mentoring/mentor-quotation-hours';
import { MentoringHandoverService, MONTHLY_HOURS_LOCKED_MESSAGE } from '../mentoring/mentoring-handover.service';
import { PricingService } from '../pricing/pricing.service';

import { AcceptQuotationDto, GenerateQuotationDto, SendQuotationToFinanceDto } from './dto/quotation.dto';


const MIXED_CURRICULUM_GRADE_MESSAGE =
  'A quotation cannot include Requirements with different Curriculum and Grade combinations. Correct the Requirements so they share one Curriculum and Grade, then try again.';

const MISSING_FINANCE_MESSAGE =
  'Configuration Error: Finance Settings (Registration Fee) are not configured. Configure the DEFAULT finance setting before generating a quotation.';

const MISSING_ACCOUNT_DETAILS_MESSAGE =
  'Quotation account details are not configured. Set Account Holder Name, Bank Name, Account Number, and IBAN in Finance/Quotation settings before generating a quotation.';

@Injectable()
export class QuotationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly idGenerator: IdGeneratorService,
    private readonly pricingService: PricingService,
    private readonly authzService: AuthorizationService,
    private readonly mentoringHandover: MentoringHandoverService,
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
    if (!(await this.mentoringHandover.isHandedOver(client, studentId))) return { handedOver: false, changes: [] };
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

  public canGenerateQuotation(lead: { status: string }): boolean {
    return QuotationService.QUOTATION_LEAD_STATUSES.includes(lead?.status);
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

  /** Mark a quotation as sent to Finance. Several per student may be sent; it cannot be undone. */
  async sendToFinance(quotationId: string, dto: SendQuotationToFinanceDto, currentUser: RequestUser) {
    if (dto.paymentScreenshotShared !== true) {
      throw new BadRequestException('Confirm the payment screenshot was shared with Finance before sending.');
    }
    const quotation = await this.prisma.quotation.findUnique({ where: { id: quotationId }, include: { lead: true } });
    if (!quotation) throw new NotFoundException('Quotation not found');

    await this.assertCanWorkOnStudent(
      this.prisma,
      { id: quotation.studentId, lead: quotation.lead },
      currentUser,
      'You do not have permission to send this quotation to Finance',
    );
    if (quotation.sentToFinanceAt) throw new BadRequestException('This quotation was already sent to Finance.');

    return this.prisma.$transaction(async (tx) => {
      // Only the first send counts, even if two people press Send at once.
      const { count } = await tx.quotation.updateMany({
        where: { id: quotationId, sentToFinanceAt: null },
        data: { sentToFinanceAt: new Date(), sentToFinanceById: currentUser.id, paymentScreenshotShared: true },
      });
      if (count === 0) throw new BadRequestException('This quotation was already sent to Finance.');
      await this.audit.recordInTx(tx, {
        entityType: 'Quotation',
        entityId: quotationId,
        action: 'QUOTATION_SENT_TO_FINANCE',
        actorUserId: currentUser.id,
        newValue: { quotationNumber: quotation.quotationNumber, paymentScreenshotShared: true },
      });
      return tx.quotation.findUnique({
        where: { id: quotationId },
        include: QuotationService.LIST_INCLUDE,
      });
    });
  }

  private static readonly LIST_INCLUDE = {
    lineItems: true,
    creator: { select: { id: true, email: true } },
    sentToFinanceBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
    financeAcceptedBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
  } as const;

  /** Quotations Sales sent to Finance, waiting first. Finance sees nothing else (owner decision 2026-12-14). */
  async listForFinance(state: 'waiting' | 'accepted' | 'all' = 'waiting') {
    const where: Prisma.QuotationWhereInput = { sentToFinanceAt: { not: null } };
    if (state === 'waiting') where.financeAcceptedAt = null;
    if (state === 'accepted') where.financeAcceptedAt = { not: null };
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
      this.prisma.quotation.count({ where: { sentToFinanceAt: { not: null }, financeAcceptedAt: null } }),
    ]);
    return { rows, waiting };
  }

  /** Finance accepts a sent quotation after checking the payment screenshot. Cannot be undone. */
  async acceptByFinance(quotationId: string, dto: AcceptQuotationDto, currentUser: RequestUser) {
    if (dto.paymentScreenshotChecked !== true) {
      throw new BadRequestException('Confirm you checked the payment screenshot before accepting.');
    }
    const quotation = await this.prisma.quotation.findUnique({ where: { id: quotationId } });
    if (!quotation || !quotation.sentToFinanceAt) throw new NotFoundException('Quotation not found');
    if (quotation.financeAcceptedAt) throw new BadRequestException('This quotation was already accepted.');

    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.quotation.updateMany({
        where: { id: quotationId, sentToFinanceAt: { not: null }, financeAcceptedAt: null },
        data: { financeAcceptedAt: new Date(), financeAcceptedById: currentUser.id },
      });
      if (count === 0) throw new BadRequestException('This quotation was already accepted.');
      await this.audit.recordInTx(tx, {
        entityType: 'Quotation',
        entityId: quotationId,
        action: 'QUOTATION_ACCEPTED_BY_FINANCE',
        actorUserId: currentUser.id,
        newValue: { quotationNumber: quotation.quotationNumber, paymentScreenshotChecked: true },
      });
      return tx.quotation.findUnique({ where: { id: quotationId }, include: QuotationService.LIST_INCLUDE });
    });
  }

  /** What the Quotation Builder needs for one student, for people who cannot open the lead page (Mentors). */
  async builderFor(studentId: string, currentUser: RequestUser) {
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: {
        curriculum: true,
        grade: true,
        requirements: { where: { removedAt: null }, include: { subject: true, curriculum: true, grade: true } },
        lead: { select: { id: true, businessId: true, status: true, firstName: true, lastName: true, primaryPhone: true, assignedToUserId: true } },
      },
    });
    if (!student) throw new NotFoundException('Student not found');
    await this.assertCanWorkOnStudent(this.prisma, student, currentUser, 'You do not have permission to generate quotations for this student');
    const { lead, ...rest } = student;
    const { assignedToUserId: _owner, ...leadView } = lead;
    void _owner;
    return { student: rest, lead: leadView, handedOver: await this.mentoringHandover.isHandedOver(this.prisma, student.id) };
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

  private snapshotParent(lead: { firstName?: string | null; lastName?: string | null; primaryPhone?: string | null }) {
    const parentName = [lead.firstName, lead.lastName].filter(Boolean).join(' ').trim();
    return {
      parentName: parentName || 'Unknown',
      parentPhone: lead.primaryPhone || 'Unknown',
      parentEmail: null as string | null,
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
          `Subject ${req.subject?.name ?? req.subjectId} is missing a Curriculum or Grade. Correct the Requirement before generating a quotation.`,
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

  private async loadAuthoritativeFinanceSetting(tx: PrismaTxClient | PrismaService) {
    const financeSetting = await tx.financeSetting.findUnique({
      where: { code: 'DEFAULT' },
    });

    if (!financeSetting) {
      throw new BadRequestException(MISSING_FINANCE_MESSAGE);
    }

    if (financeSetting.registrationFee === null || financeSetting.registrationFee === undefined) {
      throw new BadRequestException(MISSING_FINANCE_MESSAGE);
    }

    if (financeSetting.currency !== 'AED') {
      throw new BadRequestException('Quotation currency must be AED.');
    }

    const accountHolderName = financeSetting.accountHolderName?.trim();
    const bankName = financeSetting.bankName?.trim();
    const accountNumber = financeSetting.accountNumber?.trim();
    const iban = financeSetting.iban?.trim();

    if (!accountHolderName || !bankName || !accountNumber || !iban) {
      throw new BadRequestException(MISSING_ACCOUNT_DETAILS_MESSAGE);
    }

    return {
      registrationFee: Number(financeSetting.registrationFee),
      currency: financeSetting.currency,
      accountHolderName,
      bankName,
      accountNumber,
      iban,
    };
  }

  private async _calculateQuotation(dto: GenerateQuotationDto, tx: PrismaTxClient | PrismaService) {
    const student = await tx.student.findUnique({
      where: { id: dto.studentId },
      include: {
        lead: true,
        requirements: {
          where: { removedAt: null },
          include: { subject: true, curriculum: true, grade: true },
        },
      },
    });

    if (!student) throw new NotFoundException('Student not found');
    if (!student.lead) throw new BadRequestException('Student must be attached to a Lead');

    // After handover the student is already enrolled and the registration fee is paid: Mentoring quotes
    // the monthly fee from the 2nd month on, whatever the lead stage, and never charges the fee again.
    const handedOver = await this.mentoringHandover.isHandedOver(tx, student.id);
    if (!handedOver && !this.canGenerateQuotation(student.lead)) {
      throw new BadRequestException('A quotation can only be generated when the lead is Demo Completed, Negotiation or Enrolled.');
    }

    const financeSetting = await this.loadAuthoritativeFinanceSetting(tx);

    if (student.requirements.length === 0) {
      throw new BadRequestException('Student has no subjects/requirements selected.');
    }

    const header = this.resolveAuthoritativeCurriculumGrade(student.requirements);
    const parent = this.snapshotParent(student.lead);

    const lineItems = [];
    let totalMonthlyHours = 0;
    let normalMonthlyTotal = 0;
    let minNormalRate = Infinity;
    // An all-subjects offer wins; otherwise each subject may carry its own offer rate.
    const globalOffer = dto.offerHourlyRate || null;
    let offeredMonthlyTotal = 0;
    let anySubjectOffer = false;

    for (const req of student.requirements) {
      const override = dto.subjectHours?.find((sh) => sh.subjectId === req.subjectId);
      const hours = override ? Number(override.monthlyHours) : (req.monthlyHours ? Number(req.monthlyHours) : 0);

      if (!hours || hours <= 0) {
        throw new BadRequestException(`Monthly hours missing or invalid for subject ${req.subject.name}.`);
      }

      const { rate: normalRate, source: pricingSource } = await this.pricingService.resolveHourlyRate(
        req.curriculumId,
        req.grade.sortOrder,
        req.subjectId,
        req.gradeId,
        tx,
      );

      if (normalRate < minNormalRate) {
        minNormalRate = normalRate;
      }

      const subjectOffer = globalOffer ? null : (override?.offerHourlyRate || null);
      if (subjectOffer !== null && subjectOffer > normalRate) {
        throw new BadRequestException(
          `Offer rate for ${req.subject.name} (${subjectOffer}) cannot exceed its normal rate (${normalRate}).`,
        );
      }
      const appliedOfferRate = globalOffer || subjectOffer;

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
      });
    }

    if (dto.offerHourlyRate !== undefined && dto.offerHourlyRate !== null) {
      if (dto.offerHourlyRate <= 0) {
        throw new BadRequestException(`Offer hourly rate must be greater than 0.`);
      }
      if (dto.offerHourlyRate > minNormalRate) {
        throw new BadRequestException(
          `Offer hourly rate (${dto.offerHourlyRate}) cannot exceed the lowest applicable normal rate (${minNormalRate}).`,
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

    const registrationFee = handedOver ? 0 : financeSetting.registrationFee;
    const totalAmountDue = finalMonthly + registrationFee;

    return {
      student,
      currency: financeSetting.currency,
      registrationFee,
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
    if (changes.length > 0) await assertMentorHoursFit(this.prisma, dto.studentId, changes);

    const result = await this._calculateQuotation(dto, this.prisma);
    const { student: _student, ...preview } = result;
    void _student;
    return preview;
  }

  async generateQuotation(dto: GenerateQuotationDto, currentUser: RequestUser) {
    return this.prisma.$transaction(async (tx) => {
      const studentCheck = await tx.student.findUnique({
        where: { id: dto.studentId },
        include: { lead: true },
      });
      if (!studentCheck) throw new NotFoundException('Student not found');

      await this.assertCanWorkOnStudent(tx, studentCheck, currentUser, 'You do not have permission to generate quotations for this student');

      // Serialise with a concurrent handover for this lead, then apply the Mentoring rule before any write.
      await tx.$executeRaw`SELECT 1 FROM leads WHERE id = ${studentCheck.leadId} FOR UPDATE`;
      const { handedOver, changes } = await this.hoursChangesAfterHandover(tx, studentCheck.id, dto.subjectHours, currentUser.id);

      const calc = await this._calculateQuotation(dto, tx);

      // After handover only the Mentor or the Mentoring Head gets here with a change; it becomes the student's agreed hours.
      if (changes.length > 0) await saveMentorHours(tx, this.audit, studentCheck.id, changes, currentUser.id);
      if (!handedOver && dto.subjectHours && dto.subjectHours.length > 0) {
        for (const sh of dto.subjectHours) {
          await tx.requirement.updateMany({
            where: { studentId: studentCheck.id, subjectId: sh.subjectId },
            data: { monthlyHours: sh.monthlyHours, ...(sh.hoursPeriod ? { hoursPeriod: sh.hoursPeriod } : {}) },
          });
        }
      }

      const quotationNumber = await this.idGenerator.nextIdInTx(tx, 'QUO');

      const quotation = await tx.quotation.create({
        data: {
          quotationNumber,
          studentId: calc.student.id,
          leadId: calc.student.leadId,
          quotationDate: new Date(),
          currency: calc.currency,
          status: 'GENERATED',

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
          offerHourlyRate: calc.offerHourlyRate,
          offerMonthlyTotal: calc.offerMonthlyTotal,
          savingAmount: calc.savingAmount,
          savingPercentage: calc.savingPercentage,
          registrationFee: calc.registrationFee,
          totalAmountDue: calc.totalAmountDue,
          createdBy: currentUser.id,
          lineItems: {
            create: calc.lineItems,
          },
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
  }
}
