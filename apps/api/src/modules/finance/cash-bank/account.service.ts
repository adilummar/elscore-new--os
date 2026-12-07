import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Currency, FinanceAccount, FinanceAccountStatus, LedgerSourceModule, Prisma, TransferStatus } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { paginate } from '../../../common/pagination/paginate.util';
import { PrismaService } from '../../../common/prisma/prisma.service';

import {
  CreateAccountDto,
  DeactivateAccountDto,
  ListAccountsQueryDto,
  ListEntriesQueryDto,
  PostDirectEntryDto,
  ReverseEntryDto,
  SummaryQueryDto,
  UpdateAccountDto,
} from './dto/cash-bank.dto';
import { ExchangeRateService } from './exchange-rate.service';
import { LedgerService } from './ledger.service';

/** Source modules whose entries may be reversed through the Cash & Bank screen. */
const DIRECTLY_REVERSIBLE: LedgerSourceModule[] = [LedgerSourceModule.DIRECT, LedgerSourceModule.ADJUSTMENT];

@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly rates: ExchangeRateService,
  ) {}

  async create(dto: CreateAccountDto, actorUserId: string) {
    const name = dto.name.trim();
    const duplicate = await this.prisma.financeAccount.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (duplicate) throw new ConflictException('An account with this name already exists');

    return this.prisma.$transaction(async (tx) => {
      const businessId = await this.idGenerator.nextIdInTx(tx, 'FAC');
      const account = await tx.financeAccount.create({
        data: {
          businessId,
          name,
          type: dto.type,
          currency: dto.currency,
          institution: dto.institution?.trim() || null,
          country: dto.country?.trim() || null,
          openingBalance: new Prisma.Decimal(dto.openingBalance),
          openingBalanceDate: new Date(dto.openingBalanceDate),
          createdBy: actorUserId,
        },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'FINANCE_ACCOUNT',
        entityId: account.id,
        action: 'ACCOUNT_CREATED',
        actorUserId,
        newValue: { businessId, name, type: dto.type, currency: dto.currency, openingBalance: dto.openingBalance },
      });
      return this.withBalance(account);
    });
  }

  /** Only descriptive fields can change. Currency, type and history are fixed once created. */
  async update(id: string, dto: UpdateAccountDto, actorUserId: string) {
    const account = await this.getOrThrow(id);
    const data: Prisma.FinanceAccountUpdateInput = {};
    if (dto.name !== undefined) {
      const name = dto.name.trim();
      const clash = await this.prisma.financeAccount.findFirst({
        where: { name: { equals: name, mode: 'insensitive' }, NOT: { id } },
        select: { id: true },
      });
      if (clash) throw new ConflictException('An account with this name already exists');
      data.name = name;
    }
    if (dto.institution !== undefined) data.institution = dto.institution.trim() || null;
    if (dto.country !== undefined) data.country = dto.country.trim() || null;

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.financeAccount.update({ where: { id }, data });
      await this.audit.recordInTx(tx, {
        entityType: 'FINANCE_ACCOUNT',
        entityId: id,
        action: 'ACCOUNT_UPDATED',
        actorUserId,
        oldValue: { name: account.name, institution: account.institution, country: account.country },
        newValue: { name: updated.name, institution: updated.institution, country: updated.country },
      });
      return this.withBalance(updated);
    });
  }

  /** Closes an account: records the final balance and blocks new transactions. History is kept. */
  async deactivate(id: string, dto: DeactivateAccountDto, actorUserId: string) {
    const account = await this.getOrThrow(id);
    if (account.status === FinanceAccountStatus.INACTIVE) throw new ConflictException('Account is already inactive');

    const pending = await this.prisma.fundTransfer.count({
      where: {
        status: TransferStatus.PENDING_CONFIRMATION,
        OR: [{ sourceAccountId: id }, { destinationAccountId: id }],
      },
    });
    if (pending > 0) {
      throw new BadRequestException('Resolve pending transfers for this account before closing it');
    }

    await this.assertFinalReconciliation(account);

    return this.prisma.$transaction(async (tx) => {
      const closingBalance = await this.ledger.balanceOf(tx, account);
      if (!closingBalance.isZero() && !dto.remainingFundsNote?.trim()) {
        throw new BadRequestException(
          `The account still holds ${closingBalance.toFixed(2)}. State where the remaining funds went (remainingFundsNote).`,
        );
      }
      const updated = await tx.financeAccount.update({
        where: { id },
        data: { status: FinanceAccountStatus.INACTIVE, closedAt: new Date(), closingBalance },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'FINANCE_ACCOUNT',
        entityId: id,
        action: 'ACCOUNT_DEACTIVATED',
        actorUserId,
        reason: dto.reason,
        newValue: { closingBalance: closingBalance.toFixed(2), remainingFundsNote: dto.remainingFundsNote?.trim() },
      });
      return this.withBalance(updated);
    });
  }

  /**
   * Module 9: closing needs a final reconciliation. Every entry must be covered by a closed
   * statement period and nothing may be left unreconciled (a reversed entry and its reversal
   * cancel each other, so that pair is ignored). An account with no activity can close freely.
   */
  private async assertFinalReconciliation(account: FinanceAccount) {
    const last = await this.prisma.ledgerEntry.findFirst({
      where: { accountId: account.id },
      orderBy: { entryDate: 'desc' },
      select: { entryDate: true },
    });
    if (!last) return;

    const closedEnd = await this.ledger.closedThrough(this.prisma, account.id);
    if (!closedEnd || last.entryDate > closedEnd) {
      throw new BadRequestException(
        `Complete a final reconciliation through ${last.entryDate.toISOString().slice(0, 10)} before closing this account`,
      );
    }

    const open = await this.prisma.ledgerEntry.findMany({
      where: { accountId: account.id, reconciliation: { in: ['UNMATCHED', 'DIFFERENCE'] } },
      select: { id: true, status: true, reversesEntryId: true },
    });
    const openIds = new Set(open.map((e) => e.id));
    const unresolved = open.filter((e) => {
      if (e.status === 'REVERSED') return !open.some((r) => r.reversesEntryId === e.id); // original whose reversal is also open
      if (e.reversesEntryId) return !openIds.has(e.reversesEntryId); // reversal whose original is also open
      return true;
    });
    if (unresolved.length > 0) {
      throw new BadRequestException(
        `${unresolved.length} entr${unresolved.length === 1 ? 'y is' : 'ies are'} still unreconciled; match or resolve them before closing the account`,
      );
    }
  }

  async reactivate(id: string, actorUserId: string) {
    const account = await this.getOrThrow(id);
    if (account.status === FinanceAccountStatus.ACTIVE) throw new ConflictException('Account is already active');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.financeAccount.update({
        where: { id },
        data: { status: FinanceAccountStatus.ACTIVE, closedAt: null, closingBalance: null },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'FINANCE_ACCOUNT',
        entityId: id,
        action: 'ACCOUNT_REACTIVATED',
        actorUserId,
      });
      return this.withBalance(updated);
    });
  }

  async list(query: ListAccountsQueryDto) {
    const accounts = await this.prisma.financeAccount.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.type ? { type: query.type } : {}),
        ...(query.currency ? { currency: query.currency } : {}),
        ...(query.country ? { country: { equals: query.country, mode: 'insensitive' } } : {}),
      },
      orderBy: [{ status: 'asc' }, { name: 'asc' }],
    });
    const balances = await this.ledger.balances(this.prisma, accounts);
    return accounts.map((a) => ({ ...a, balance: (balances.get(a.id) ?? a.openingBalance).toFixed(2) }));
  }

  async get(id: string) {
    return this.withBalance(await this.getOrThrow(id));
  }

  async listEntries(id: string, query: ListEntriesQueryDto) {
    await this.getOrThrow(id);
    const entryDate: Prisma.DateTimeFilter = {};
    if (query.from) entryDate.gte = new Date(query.from);
    if (query.to) entryDate.lte = new Date(query.to);

    return paginate(this.prisma.ledgerEntry as never, {
      where: {
        accountId: id,
        ...(query.from || query.to ? { entryDate } : {}),
        ...(query.direction ? { direction: query.direction } : {}),
        ...(query.sourceModule ? { sourceModule: query.sourceModule } : {}),
        ...(query.reconciliation ? { reconciliation: query.reconciliation } : {}),
      },
      orderBy: [{ entryDate: 'desc' }, { id: 'desc' }],
      limit: query.limit,
      cursor: query.cursor,
    });
  }

  /**
   * Per-currency totals (never mixed) plus an optional consolidated figure in a
   * reporting currency. Converted values state the rate and rate date used and are
   * for reporting only. Currencies without a recorded rate are listed, not guessed.
   */
  async summary(query: SummaryQueryDto) {
    const asOf = query.asOf ? new Date(query.asOf) : new Date();
    const knownAt = query.ratesKnownAt ? new Date(query.ratesKnownAt) : undefined;
    const accounts = await this.prisma.financeAccount.findMany({ orderBy: { name: 'asc' } });
    const balances = await this.ledger.balances(this.prisma, accounts, asOf);

    const byCurrency = new Map<Currency, Prisma.Decimal>();
    for (const a of accounts) {
      if (a.status === FinanceAccountStatus.INACTIVE && (balances.get(a.id) ?? new Prisma.Decimal(0)).isZero()) continue;
      byCurrency.set(a.currency, (byCurrency.get(a.currency) ?? new Prisma.Decimal(0)).add(balances.get(a.id) ?? 0));
    }

    const totals = [...byCurrency.entries()].map(([currency, total]) => ({ currency, total: total.toFixed(2) }));

    let consolidated: {
      reportingCurrency: Currency;
      total: string;
      conversions: Array<{ currency: Currency; rate: string; rateDate: Date }>;
      missingRates: Currency[];
    } | null = null;

    if (query.reportingCurrency) {
      const target = query.reportingCurrency;
      let sum = new Prisma.Decimal(0);
      const conversions: Array<{ currency: Currency; rate: string; rateDate: Date }> = [];
      const missingRates: Currency[] = [];
      for (const [currency, total] of byCurrency) {
        const resolved = await this.rates.resolve(currency, target, asOf, knownAt);
        if (!resolved) {
          missingRates.push(currency);
          continue;
        }
        sum = sum.add(total.mul(resolved.rate));
        if (currency !== target) {
          conversions.push({ currency, rate: resolved.rate.toString(), rateDate: resolved.rateDate });
        }
      }
      consolidated = { reportingCurrency: target, total: sum.toFixed(2), conversions, missingRates };
    }

    return { asOf, totals, consolidated };
  }

  /** Every account with its balance as of a date (for the Cash & Bank position report). */
  async positions(asOf: Date) {
    const accounts = await this.prisma.financeAccount.findMany({ orderBy: [{ currency: 'asc' }, { name: 'asc' }] });
    const balances = await this.ledger.balances(this.prisma, accounts, asOf);
    return accounts.map((a) => ({
      id: a.id,
      businessId: a.businessId,
      name: a.name,
      type: a.type,
      institution: a.institution,
      country: a.country,
      currency: a.currency,
      status: a.status,
      balance: (balances.get(a.id) ?? new Prisma.Decimal(0)).toFixed(2),
    }));
  }

  /** Direct bank/cash item with no source record (bank fee, interest...). */
  async postDirect(accountId: string, dto: PostDirectEntryDto, actorUserId: string) {
    return this.prisma.$transaction((tx) =>
      this.ledger.postInTx(tx, {
        accountId,
        direction: dto.direction,
        amount: dto.amount,
        entryDate: new Date(dto.entryDate),
        description: dto.description.trim(),
        sourceModule: LedgerSourceModule.DIRECT,
        category: dto.category.trim().toUpperCase(),
        paymentMethod: dto.paymentMethod,
        bankReference: dto.bankReference,
        evidenceRef: dto.evidenceRef,
        idempotencyKey: `direct:${dto.idempotencyKey}`,
        actorUserId,
      }),
    );
  }

  /**
   * Reverses a direct or adjustment entry. Entries created by other modules
   * (collections, expenses, transfers...) must be corrected in that module.
   */
  async reverseDirect(entryId: string, dto: ReverseEntryDto, actorUserId: string) {
    const entry = await this.prisma.ledgerEntry.findUnique({ where: { id: entryId } });
    if (!entry) throw new NotFoundException('Ledger entry not found');
    if (!DIRECTLY_REVERSIBLE.includes(entry.sourceModule)) {
      throw new BadRequestException('This entry belongs to another finance record; correct it there');
    }
    return this.prisma.$transaction((tx) => this.ledger.reverseInTx(tx, entryId, dto.reason, actorUserId));
  }

  private async getOrThrow(id: string): Promise<FinanceAccount> {
    const account = await this.prisma.financeAccount.findUnique({ where: { id } });
    if (!account) throw new NotFoundException('Account not found');
    return account;
  }

  private async withBalance(account: FinanceAccount) {
    const balance = await this.ledger.balanceOf(this.prisma, account);
    return { ...account, balance: balance.toFixed(2) };
  }
}
