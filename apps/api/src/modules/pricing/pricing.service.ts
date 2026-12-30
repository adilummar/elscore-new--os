import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { Currency } from '@prisma/client';

import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

import { CreatePricingSlabDto, UpdatePricingSlabDto, CreateExceptionalRateDto, UpdateExceptionalRateDto, UpsertFinanceSettingDto } from './dto/pricing.dto';

/** The AED row keeps its old code. */
const settingCode = (currency: Currency) => (currency === Currency.INR ? 'INR' : 'DEFAULT');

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
    return this.prisma.$transaction(async (tx) => {
      // gradeFrom/gradeTo are Grade.sortOrder values, not displayed grade numbers.
      // Check for overlapping/ambiguous active slabs
      const existing = await tx.pricingSlab.findFirst({
        where: {
          curriculumId: dto.curriculumId,
          currency: dto.currency,
          isActive: true,
          OR: [
            { gradeFrom: { lte: dto.gradeTo }, gradeTo: { gte: dto.gradeFrom } }
          ]
        },
      });

      if (existing) {
        throw new BadRequestException(`An active ${dto.currency} pricing slab already exists for this curriculum and overlapping grade range.`);
      }

      const slab = await tx.pricingSlab.create({
        data: {
          businessId: 'SLAB-' + Date.now(), // Minimal fallback since no sequence for SLAB
          curriculumId: dto.curriculumId,
          gradeFrom: dto.gradeFrom,
          gradeTo: dto.gradeTo,
          hourlyRate: dto.hourlyRate,
          currency: dto.currency,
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
            currency: dto.currency,
            isActive: true,
            gradeFrom: { lte: dto.gradeTo },
            gradeTo: { gte: dto.gradeFrom },
          },
        });
        if (existing) {
          throw new BadRequestException(`An active ${dto.currency} pricing slab already exists for this curriculum and overlapping grade range.`);
        }
      }

      const slab = await tx.pricingSlab.update({
        where: { id },
        data: {
          curriculumId: dto.curriculumId,
          gradeFrom: dto.gradeFrom,
          gradeTo: dto.gradeTo,
          hourlyRate: dto.hourlyRate,
          currency: dto.currency,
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
    return this.prisma.$transaction(async (tx) => {
      if (gradeId) {
        const grade = await tx.grade.findUnique({ where: { id: gradeId }, select: { id: true } });
        if (!grade) throw new BadRequestException('Grade not found.');
      }
      await this.assertNoActiveConflict(tx, dto.subjectId, gradeId, dto.currency);

      const rate = await tx.exceptionalSubjectRate.create({
        data: {
          // Random suffix: several grades can be saved within the same millisecond.
          businessId: 'EXR-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
          subjectId: dto.subjectId,
          gradeId,
          hourlyRate: dto.hourlyRate,
          currency: dto.currency,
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
   * Resolves the normal hourly rate for a subject in one currency. Prices are never converted.
   * Pass the active transaction client during quotation generation so pricing
   * is read from the same transaction as the quotation snapshot.
   */
  async resolveHourlyRate(
    curriculumId: string,
    gradeSortOrder: number,
    subjectId: string,
    gradeId: string | null | undefined,
    currency: Currency,
    db: PrismaTxClient | PrismaService = this.prisma,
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
      throw new NotFoundException(`No ${currency} price is set for this curriculum and grade. Add it in Pricing Settings.`);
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
          ? `An active ${currency} exceptional rate already exists for this subject and grade.`
          : `An active ${currency} all-grades exceptional rate already exists for this subject.`,
      );
    }
  }

  async getFinanceSetting(currency: Currency = Currency.AED, db: PrismaTxClient | PrismaService = this.prisma) {
    return db.financeSetting.findUnique({ where: { code: settingCode(currency) } });
  }

  /** INR for an Indian number once the INR account details are set up, otherwise AED. */
  async currencyForPhone(phone: string | null | undefined, db: PrismaTxClient | PrismaService = this.prisma): Promise<Currency> {
    if (!/^(\+|00)91/.test((phone ?? '').replace(/[\s()-]/g, ''))) return Currency.AED;
    return (await this.getFinanceSetting(Currency.INR, db)) ? Currency.INR : Currency.AED;
  }

  async upsertFinanceSetting(dto: UpsertFinanceSettingDto, userId: string) {
    const { currency } = dto;
    const code = settingCode(currency);
    const codeLabel = currency === Currency.INR ? 'IFSC code' : 'IBAN';
    const accountHolderName = dto.accountHolderName.trim();
    const bankName = dto.bankName.trim();
    const accountNumber = dto.accountNumber.trim();
    const iban = currency === Currency.INR ? dto.iban.trim().toUpperCase() : dto.iban.trim();

    if (!accountHolderName || !bankName || !accountNumber || !iban) {
      throw new BadRequestException(
        `Account Holder Name, Bank Name, Account Number, and ${codeLabel} are required.`,
      );
    }
    if (currency === Currency.INR && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(iban)) {
      throw new BadRequestException('The IFSC code must be 11 characters, for example HDFC0001234.');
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
