import { BadRequestException, Injectable } from '@nestjs/common';
import { Currency, Prisma } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { PrismaService } from '../../../common/prisma/prisma.service';

import { SetExchangeRateDto } from './dto/cash-bank.dto';

export interface ResolvedRate {
  rate: Prisma.Decimal;
  rateDate: Date;
  /** True when the stored rate was for the opposite direction and has been inverted. */
  inverted: boolean;
}

/**
 * Exchange rates are used only for consolidated reporting and cross-currency
 * transfers. Original transaction amounts are never converted or changed.
 */
@Injectable()
export class ExchangeRateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async set(dto: SetExchangeRateDto, actorUserId: string) {
    if (dto.fromCurrency === dto.toCurrency) {
      throw new BadRequestException('From and to currency must differ');
    }
    const rate = new Prisma.Decimal(dto.rate);
    if (rate.lte(0)) throw new BadRequestException('Rate must be greater than zero');
    const rateDate = new Date(dto.rateDate);

    // Rates are never overwritten: a correction is a new row, and the newest row for a date wins.
    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.exchangeRate.findFirst({
        where: { fromCurrency: dto.fromCurrency, toCurrency: dto.toCurrency, rateDate },
        orderBy: { createdAt: 'desc' },
      });
      const saved = await tx.exchangeRate.create({
        data: { fromCurrency: dto.fromCurrency, toCurrency: dto.toCurrency, rate, rateDate, enteredBy: actorUserId },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'EXCHANGE_RATE',
        entityId: saved.id,
        action: previous ? 'EXCHANGE_RATE_CHANGED' : 'EXCHANGE_RATE_SET',
        actorUserId,
        oldValue: previous ? { rate: previous.rate.toString() } : undefined,
        newValue: { rate: rate.toString(), pair: `${dto.fromCurrency}/${dto.toCurrency}`, rateDate: dto.rateDate },
      });
      return saved;
    });
  }

  list(from?: Currency, to?: Currency) {
    return this.prisma.exchangeRate.findMany({
      where: { ...(from ? { fromCurrency: from } : {}), ...(to ? { toCurrency: to } : {}) },
      orderBy: [{ rateDate: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
  }

  /**
   * Latest rate on or before `asOf`, using the inverse of the opposite pair when needed.
   * `knownAt` ignores rates entered after that moment, which reproduces an old report exactly.
   */
  async resolve(from: Currency, to: Currency, asOf: Date = new Date(), knownAt?: Date): Promise<ResolvedRate | null> {
    if (from === to) return { rate: new Prisma.Decimal(1), rateDate: asOf, inverted: false };
    const known = knownAt ? { createdAt: { lte: knownAt } } : {};

    const [direct, opposite] = await Promise.all([
      this.prisma.exchangeRate.findFirst({
        where: { fromCurrency: from, toCurrency: to, rateDate: { lte: asOf }, ...known },
        orderBy: [{ rateDate: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.exchangeRate.findFirst({
        where: { fromCurrency: to, toCurrency: from, rateDate: { lte: asOf }, ...known },
        orderBy: [{ rateDate: 'desc' }, { createdAt: 'desc' }],
      }),
    ]);

    if (direct && (!opposite || direct.rateDate >= opposite.rateDate)) {
      return { rate: direct.rate, rateDate: direct.rateDate, inverted: false };
    }
    if (opposite) {
      return { rate: new Prisma.Decimal(1).div(opposite.rate), rateDate: opposite.rateDate, inverted: true };
    }
    return null;
  }
}
