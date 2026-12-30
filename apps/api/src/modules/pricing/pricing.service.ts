import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { Currency } from '@prisma/client';

import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

import { CreatePricingSlabDto, UpdatePricingSlabDto, CreateExceptionalRateDto, UpdateExceptionalRateDto, UpsertFinanceSettingDto } from './dto/pricing.dto';

/** The quotation settings of a currency: its registration fee and the account parents pay into. */
export const financeSettingCode = (currency: Currency) => (currency === Currency.AED ? 'DEFAULT' : currency);

@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getPricingSlabs() {
    return this.prisma.pricingSlab.findMany({
      include: { curriculum: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createPricingSlab(dto: CreatePricingSlabDto, userId: string) {
    this.assertOrderedGradeRange(dto.gradeFrom, dto.gradeTo);
    const currency = dto.currency ?? Currency.AED;
    return this.prisma.$transaction(async (tx) => {
      // gradeFrom/gradeTo are Grade.sortOrder values, not displayed grade numbers.
      // Check for overlapping/ambiguous active slabs
      const existing = await tx.pricingSlab.findFirst({
        where: {
          curriculumId: dto.curriculumId,
          currency,
          isActive: true,
          OR: [
            { gradeFrom: { lte: dto.gradeTo }, gradeTo: { gte: dto.gradeFrom } }
          ]
        },
      });

      if (existing) {
        throw new BadRequestException('An active pricing slab already exists for this curriculum and overlapping grade range.');
      }

      const slab = await tx.pricingSlab.create({
        data: {
          businessId: 'SLAB-' + Date.now(), // Minimal fallback since no sequence for SLAB
          curriculumId: dto.curriculumId,
          gradeFrom: dto.gradeFrom,
          gradeTo: dto.gradeTo,
          hourlyRate: dto.hourlyRate,
          currency,
          createdBy: userId,
        },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'PricingSlab',
        entityId: slab.id,
        action: 'CREATED',
        actorUserId: userId,
        newValue: slab,
      });

      return slab;
    });
  }

  async updatePricingSlab(id: string, dto: CreatePricingSlabDto, userId: string) {
    this.assertOrderedGradeRange(dto.gradeFrom, dto.gradeTo);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.pricingSlab.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Pricing slab not found');

      if (current.isActive) {
        const existing = await tx.pricingSlab.findFirst({
          where: {
            id: { not: id },
            curriculumId: dto.curriculumId,
            // A slab stays in the price list it was made in.
            currency: current.currency,
            isActive: true,
            gradeFrom: { lte: dto.gradeTo },
            gradeTo: { gte: dto.gradeFrom },
          },
        });
        if (existing) {
          throw new BadRequestException('An active pricing slab already exists for this curriculum and overlapping grade range.');
        }
      }

      const slab = await tx.pricingSlab.update({
        where: { id },
        data: {
          curriculumId: dto.curriculumId,
          gradeFrom: dto.gradeFrom,
          gradeTo: dto.gradeTo,
          hourlyRate: dto.hourlyRate,
          updatedBy: userId,
        },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'PricingSlab',
        entityId: slab.id,
        action: 'UPDATED',
        actorUserId: userId,
        oldValue: current,
        newValue: slab,
      });

      return slab;
    });
  }

  async updatePricingSlabStatus(id: string, dto: UpdatePricingSlabDto, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const slab = await tx.pricingSlab.update({
        where: { id },
        data: { isActive: dto.isActive, updatedBy: userId },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'PricingSlab',
        entityId: slab.id,
        action: dto.isActive ? 'ACTIVATED' : 'DEACTIVATED',
        actorUserId: userId,
        newValue: { isActive: dto.isActive },
      });

      return slab;
    });
  }

  async getExceptionalRates() {
    return this.prisma.exceptionalSubjectRate.findMany({
      include: { subject: true, grade: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createExceptionalRate(dto: CreateExceptionalRateDto, userId: string) {
    const gradeId = dto.gradeId?.trim() || null;
    const currency = dto.currency ?? Currency.AED;
    return this.prisma.$transaction(async (tx) => {
      if (gradeId) {
        const grade = await tx.grade.findUnique({ where: { id: gradeId }, select: { id: true } });
        if (!grade) throw new BadRequestException('Grade not found.');
      }
      await this.assertNoActiveConflict(tx, dto.subjectId, gradeId, currency);

      const rate = await tx.exceptionalSubjectRate.create({
        data: {
          // Random suffix: several grades can be saved within the same millisecond.
          businessId: 'EXR-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
          subjectId: dto.subjectId,
          gradeId,
          hourlyRate: dto.hourlyRate,
          currency,
          createdBy: userId,
        },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'ExceptionalSubjectRate',
        entityId: rate.id,
        action: 'CREATED',
        actorUserId: userId,
        newValue: rate,
      });

      return rate;
    });
  }

  async updateExceptionalRateStatus(id: string, dto: UpdateExceptionalRateDto, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      if (dto.isActive) {
        const current = await tx.exceptionalSubjectRate.findUnique({ where: { id } });
        if (!current) throw new NotFoundException('Exceptional subject rate not found');
        await this.assertNoActiveConflict(tx, current.subjectId, current.gradeId, current.currency, id);
      }

      const rate = await tx.exceptionalSubjectRate.update({
        where: { id },
        data: { isActive: dto.isActive, updatedBy: userId },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'ExceptionalSubjectRate',
        entityId: rate.id,
        action: dto.isActive ? 'ACTIVATED' : 'DEACTIVATED',
        actorUserId: userId,
        newValue: { isActive: dto.isActive },
      });

      return rate;
    });
  }

  /**
   * Resolves the normal hourly rate for a subject, from the price list of one currency.
   * Pass the active transaction client during quotation generation so pricing
   * is read from the same transaction as the quotation snapshot.
   */
  async resolveHourlyRate(
    curriculumId: string,
    gradeSortOrder: number,
    subjectId: string,
    gradeId: string | null | undefined,
    db: PrismaTxClient | PrismaService = this.prisma,
    currency: Currency = Currency.AED,
  ): Promise<{ rate: number, source: string }> {
    // A rate for the exact grade wins over the subject's all-grades rate.
    const candidates = await db.exceptionalSubjectRate.findMany({
      where: {
        subjectId,
        currency,
        isActive: true,
        OR: gradeId ? [{ gradeId }, { gradeId: null }] : [{ gradeId: null }],
      },
    });
    const exceptional =
      candidates.find((c) => gradeId && c.gradeId === gradeId) ?? candidates.find((c) => c.gradeId === null);

    if (exceptional) {
      return { rate: Number(exceptional.hourlyRate), source: 'EXCEPTIONAL_SUBJECT' };
    }

    const slab = await db.pricingSlab.findFirst({
      where: {
        curriculumId,
        currency,
        isActive: true,
        gradeFrom: { lte: gradeSortOrder },
        gradeTo: { gte: gradeSortOrder },
      },
    });

    if (!slab) {
      throw new NotFoundException(
        currency === Currency.AED
          ? 'No applicable pricing slab found for this curriculum and grade.'
          : `There is no ${currency} price for this curriculum and grade yet. Add it in Settings, Pricing.`,
      );
    }

    return { rate: Number(slab.hourlyRate), source: 'SLAB' };
  }

  private assertOrderedGradeRange(gradeFrom: number, gradeTo: number) {
    if (gradeFrom > gradeTo) {
      throw new BadRequestException('Grade From must be the same as or before Grade To.');
    }
  }

  private async assertNoActiveConflict(
    tx: PrismaTxClient,
    subjectId: string,
    gradeId: string | null,
    currency: Currency,
    excludeId?: string,
  ) {
    const existing = await tx.exceptionalSubjectRate.findFirst({
      where: { subjectId, gradeId, currency, isActive: true, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (existing) {
      throw new BadRequestException(
        gradeId
          ? 'An active exceptional rate already exists for this subject and grade.'
          : 'An active all-grades exceptional rate already exists for this subject.',
      );
    }
  }

  async getFinanceSetting(currency: Currency = Currency.AED) {
    return this.prisma.financeSetting.findUnique({
      where: { code: financeSettingCode(currency) },
    });
  }

  async upsertFinanceSetting(dto: UpsertFinanceSettingDto, userId: string) {
    const currency = dto.currency ?? Currency.AED;
    const code = financeSettingCode(currency);

    const accountHolderName = dto.accountHolderName.trim();
    const bankName = dto.bankName.trim();
    const accountNumber = dto.accountNumber.trim();
    const iban = dto.iban.trim();

    if (!accountHolderName || !bankName || !accountNumber || !iban) {
      throw new BadRequestException(
        `Account Holder Name, Bank Name, Account Number, and ${currency === Currency.INR ? 'IFSC code' : 'IBAN'} are required.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const setting = await tx.financeSetting.upsert({
        where: { code },
        update: {
          registrationFee: dto.registrationFee,
          currency,
          accountHolderName,
          bankName,
          accountNumber,
          iban,
          updatedBy: userId,
        },
        create: {
          code,
          registrationFee: dto.registrationFee,
          currency,
          accountHolderName,
          bankName,
          accountNumber,
          iban,
          updatedBy: userId,
        },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'FinanceSetting',
        entityId: setting.id,
        action: 'UPSERTED',
        actorUserId: userId,
        newValue: {
          code: setting.code,
          registrationFee: setting.registrationFee,
          currency: setting.currency,
        },
      });

      return setting;
    });
  }
}
